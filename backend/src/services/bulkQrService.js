'use strict';
const { In, Like } = require('typeorm');
const crypto = require('crypto');
const { AppDataSource } = require('../database/data-source');
const Student = require('../entities/Student');
const Run = require('../entities/BulkQrRun');
const Item = require('../entities/BulkQrItem');
const AuditMail = require('../entities/AuditMail');
const { reveal, revealGuardianData } = require('./sensitiveDataService');
const { generateQR } = require('./qrService');
const { buildQREmail } = require('./emailService');
const { enqueueEmailOnce, uniqueEmails } = require('./emailQueueService');

const MAX_STUDENTS = 2000;
const STALE_MS = 5 * 60 * 1000;
let timer = null;
let working = false;

function recipientsFor(student, destino) {
  const studentEmail = destino !== 'apoderado' ? reveal(student, 'email') : null;
  const guardian = destino !== 'estudiante' && student.guardian ? reveal(student.guardian, 'email') : null;
  const fallback = destino !== 'estudiante' ? revealGuardianData(student.datosApoderado)?.email || null : null;
  return uniqueEmails(studentEmail, guardian || fallback).filter(email => /^\S+@\S+\.\S+$/.test(email));
}

async function prepare(scope, { studentIDs, seasonID, destino, generateMissing }) {
  if (!Array.isArray(studentIDs) || !studentIDs.length || studentIDs.length > MAX_STUDENTS || studentIDs.some(id => !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) throw new Error('Selecciona una lista válida de estudiantes.');
  if (!['estudiante', 'apoderado', 'ambos'].includes(destino) || typeof generateMissing !== 'boolean') throw new Error('Selecciona el destinatario y el tipo de envío.');
  const ids = [...new Set(studentIDs.map(Number))];
  const season = Number(seasonID);
  if (!scope?.seasonIDs.includes(season)) throw new Error('No tienes acceso a la temporada seleccionada.');
  const students = await AppDataSource.getRepository(Student).find({ where: { ID: In(ids), seasonID: season, siteID: In(scope.visibleSiteIDs) }, relations: ['guardian'], order: { apellidos: 'ASC', nombres: 'ASC', ID: 'ASC' } });
  if (students.length !== ids.length) throw new Error('La lista contiene estudiantes fuera de tu sede o temporada. Actualiza la página.');
  const items = students.map(student => {
    const recipients = recipientsFor(student, destino);
    const reason = !recipients.length ? 'Sin correo para el destinatario seleccionado.' : !student.qrUrl && !generateMissing ? 'La estudiante aún no tiene QR.' : null;
    return { studentID: student.ID, siteID: student.siteID, studentName: `${student.nombres} ${student.apellidos}`, recipients, status: reason ? 'skipped' : 'pending', detail: reason };
  });
  const ready = items.filter(item => item.status === 'pending');
  return { seasonID: season, destino, generateMissing, items, students: items.length, eligibleStudents: ready.length, recipients: ready.reduce((sum, item) => sum + item.recipients.length, 0), skippedStudents: items.length - ready.length, missingQR: students.filter(student => !student.qrUrl).length };
}

function fingerprint(prepared) {
  return crypto.createHash('sha256').update(JSON.stringify({ seasonID: prepared.seasonID, destino: prepared.destino, generateMissing: prepared.generateMissing, items: prepared.items })).digest('hex');
}

async function createRun(userID, requestID, prepared) {
  if (!/^[a-zA-Z0-9-]{16,64}$/.test(String(requestID || ''))) throw new Error('La solicitud de envío no es válida.');
  const requestKey = `${userID}:${requestID}`;
  const existing = await AppDataSource.getRepository(Run).findOne({ where: { requestKey } });
  if (existing) return existing;
  try {
    return await AppDataSource.transaction(async manager => {
      const runs = manager.getRepository(Run);
      const items = manager.getRepository(Item);
      const run = await runs.save(runs.create({ createdByUserID: userID, requestKey, seasonID: prepared.seasonID, siteIDs: [...new Set(prepared.items.map(item => item.siteID))], destino: prepared.destino, generateMissing: prepared.generateMissing }));
      await items.save(prepared.items.map(item => items.create({ ...item, runID: run.ID })));
      return run;
    });
  } catch (error) {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    const saved = await AppDataSource.getRepository(Run).findOne({ where: { requestKey } });
    if (!saved) throw error;
    return saved;
  }
}

function allowedRun(run, userID, scope) {
  return Boolean(run && run.createdByUserID === userID && scope?.seasonIDs.includes(run.seasonID) && Array.isArray(run.siteIDs) && run.siteIDs.every(id => scope.visibleSiteIDs.includes(Number(id))));
}

async function getRun(runID, userID, scope) {
  const run = await AppDataSource.getRepository(Run).findOne({ where: { ID: Number(runID) } });
  if (!allowedRun(run, userID, scope)) return null;
  const [items, mails] = await Promise.all([
    AppDataSource.getRepository(Item).find({ where: { runID: run.ID }, order: { ID: 'ASC' } }),
    AppDataSource.getRepository(AuditMail).find({ where: { idempotencyKey: Like(`bulkqr:${run.ID}:%`) }, select: ['ID', 'idempotencyKey', 'recipientEmail', 'status', 'lastError', 'sentAt'] }),
  ]);
  const byKey = new Map(mails.map(mail => [mail.idempotencyKey, mail]));
  const rows = items.map(item => ({
    ID: item.ID, studentID: item.studentID, studentName: item.studentName, status: item.status, detail: item.detail,
    recipients: item.recipients.map((email, index) => {
      const mail = byKey.get(`bulkqr:${run.ID}:${item.ID}:${index}`);
      return { email, status: mail?.status || (item.status === 'failed' ? 'failed' : item.status === 'skipped' ? 'skipped' : 'waiting'), error: mail?.lastError || null, sentAt: mail?.sentAt || null };
    }),
  }));
  const deliveries = rows.flatMap(row => row.recipients.filter(recipient => row.status !== 'skipped'));
  const done = rows.every(row => ['queued', 'skipped', 'failed'].includes(row.status)) && deliveries.every(mail => ['sent', 'failed', 'skipped'].includes(mail.status));
  return { ID: run.ID, seasonID: run.seasonID, destino: run.destino, generateMissing: run.generateMissing, createdAt: run.createdAt, done, totalStudents: rows.length, totalRecipients: deliveries.length, sent: deliveries.filter(mail => mail.status === 'sent').length, failed: deliveries.filter(mail => mail.status === 'failed').length, skippedStudents: rows.filter(row => row.status === 'skipped').length, items: rows };
}

async function processOne() {
  if (working || !AppDataSource.isInitialized) return;
  working = true;
  const lock = AppDataSource.createQueryRunner();
  let acquired = false;
  try {
    await lock.connect();
    const [row] = await lock.query("SELECT GET_LOCK('technovation_bulk_qr_worker', 0) AS acquired");
    acquired = Number(row?.acquired) === 1;
    if (!acquired) return;
    const repo = AppDataSource.getRepository(Item);
    await repo.createQueryBuilder().update().set({ status: 'pending', startedAt: null }).where('status = :status AND startedAt < :stale', { status: 'processing', stale: new Date(Date.now() - STALE_MS) }).execute();
    const item = await repo.findOne({ where: { status: 'pending' }, order: { ID: 'ASC' } });
    if (!item) return;
    item.status = 'processing'; item.startedAt = new Date(); await repo.save(item);
    try {
      const run = await AppDataSource.getRepository(Run).findOne({ where: { ID: item.runID } });
      const students = AppDataSource.getRepository(Student);
      const student = await students.findOne({ where: { ID: item.studentID, seasonID: run?.seasonID, siteID: item.siteID } });
      if (!run || !student) throw new Error('La estudiante ya no está disponible en esta sede y temporada.');
      if (!student.qrUrl) {
        if (!run.generateMissing) throw new Error('La estudiante ya no tiene un QR disponible.');
        student.qrUrl = await generateQR(student.seasonID, student.ID);
        await students.save(student);
      }
      const message = buildQREmail(item.studentName, student.qrUrl);
      for (const [index, recipientEmail] of item.recipients.entries()) {
        await enqueueEmailOnce({ recipientEmail, ...message, category: 'student_qr', relatedEntityType: 'Student', relatedEntityID: student.ID, studentID: student.ID, siteID: item.siteID, idempotencyKey: `bulkqr:${run.ID}:${item.ID}:${index}` });
      }
      item.status = 'queued'; item.detail = null;
    } catch (error) {
      item.status = 'failed'; item.detail = String(error.message || 'No fue posible preparar el envío.').slice(0, 500);
      console.error('[QR masivo] No se pudo preparar la estudiante:', item.studentID, item.detail);
    }
    await repo.save(item);
  } finally {
    try { if (acquired) await lock.query("SELECT RELEASE_LOCK('technovation_bulk_qr_worker')"); } finally { try { await lock.release(); } finally { working = false; } }
  }
}

function startBulkQrWorker() {
  if (timer) return;
  const run = () => processOne().catch(error => console.error('[QR masivo] Error:', error.message));
  run(); timer = setInterval(run, 1000);
}
function stopBulkQrWorker() { if (timer) clearInterval(timer); timer = null; }

module.exports = { prepare, fingerprint, createRun, getRun, allowedRun, processOne, startBulkQrWorker, stopBulkQrWorker };
