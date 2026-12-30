'use strict';

const { AppDataSource } = require('../database/data-source');
const AuditMailSchema = require('../entities/AuditMail');
const { deliverEmail } = require('./emailService');

const DEFAULT_INTERVAL_MS = 10_000;
const DEFAULT_BATCH_SIZE = 10;
const STALE_PROCESSING_MS = 10 * 60 * 1000;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000];

let workerTimer = null;
let workerActive = false;
let isProcessing = false;

const repository = () => AppDataSource.getRepository(AuditMailSchema);

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function uniqueEmails(...emails) {
  return [...new Set(emails.map(normalizeEmail).filter(Boolean))];
}

function retryDelay(attempt) {
  return RETRY_DELAYS_MS[Math.min(Math.max(attempt - 1, 0), RETRY_DELAYS_MS.length - 1)];
}

function serializeError(error) {
  return String(error?.message || error || 'Error desconocido').slice(0, 65_000);
}

async function enqueueEmail({ recipientEmail, subject, htmlBody, category = 'system', relatedEntityType = null, relatedEntityID = null, studentID = null, siteID = null, maxAttempts = 3, idempotencyKey = null }) {
  const normalizedRecipient = normalizeEmail(recipientEmail);
  if (!normalizedRecipient) throw new Error('No se puede encolar un correo sin destinatario');
  if (!subject || !htmlBody) throw new Error('El correo requiere asunto y contenido HTML');

  const job = repository().create({
    recipientEmail: normalizedRecipient,
    subject,
    htmlBody,
    category,
    relatedEntityType,
    relatedEntityID,
    idempotencyKey,
    studentID,
    siteID,
    maxAttempts: Math.max(1, Number(maxAttempts) || 3),
    status: 'pending',
    nextAttemptAt: new Date(),
  });
  return repository().save(job);
}

async function enqueueEmailOnce(options) {
  if (!options?.idempotencyKey) throw new Error('Se requiere una clave de idempotencia');
  const existing = await repository().findOne({ where: { idempotencyKey: options.idempotencyKey } });
  if (existing) return existing;
  try {
    return await enqueueEmail(options);
  } catch (error) {
    // The unique key also protects against two application instances racing.
    const saved = await repository().findOne({ where: { idempotencyKey: options.idempotencyKey } });
    if (saved) return saved;
    throw error;
  }
}

async function recordSkippedEmail({ recipientEmail, subject, htmlBody, category = 'system', relatedEntityType = null, relatedEntityID = null, studentID = null, siteID = null, idempotencyKey = null }) {
  const normalizedRecipient = normalizeEmail(recipientEmail);
  if (!normalizedRecipient) throw new Error('No se puede auditar un correo omitido sin destinatario');
  const job = repository().create({
    recipientEmail: normalizedRecipient,
    subject,
    htmlBody,
    category,
    relatedEntityType,
    relatedEntityID,
    idempotencyKey,
    studentID,
    siteID,
    status: 'skipped_unsubscribed',
    nextAttemptAt: null,
    lastError: 'Destinatario desuscrito de esta categoría de notificaciones.',
  });
  return repository().save(job);
}

async function recoverStaleJobs(now = new Date()) {
  const staleAt = new Date(now.getTime() - STALE_PROCESSING_MS);
  await repository()
    .createQueryBuilder()
    .update()
    .set({ status: 'pending', lockedAt: null, nextAttemptAt: now })
    .where('status = :status', { status: 'processing' })
    .andWhere('lockedAt <= :staleAt', { staleAt })
    .execute();
}

async function claimNextJob(now = new Date()) {
  const candidate = await repository()
    .createQueryBuilder('mail')
    .where('mail.status = :status', { status: 'pending' })
    .andWhere('(mail.nextAttemptAt IS NULL OR mail.nextAttemptAt <= :now)', { now })
    .orderBy('mail.createdAt', 'ASC')
    .getOne();
  if (!candidate) return null;

  const claim = await repository()
    .createQueryBuilder()
    .update()
    .set({ status: 'processing', lockedAt: now, attempts: () => 'attempts + 1', lastError: null })
    .where('ID = :id', { id: candidate.ID })
    .andWhere('status = :status', { status: 'pending' })
    .execute();
  if (claim.affected !== 1) return null;
  return repository().findOneBy({ ID: candidate.ID });
}

async function markJobSent(job, providerResponse) {
  const providerMessageID = providerResponse?.message_id || providerResponse?.data?.message_id || null;
  await repository().update(job.ID, {
    status: 'sent', sentAt: new Date(), lockedAt: null, nextAttemptAt: null, lastError: null, providerMessageID,
  });
}

async function markJobFailed(job, error) {
  const failure = { lockedAt: null, lastError: serializeError(error) };
  if (job.attempts >= job.maxAttempts) {
    await repository().update(job.ID, { ...failure, status: 'failed', nextAttemptAt: null });
    return;
  }
  await repository().update(job.ID, {
    ...failure,
    status: 'pending',
    nextAttemptAt: new Date(Date.now() + retryDelay(job.attempts)),
  });
}

async function processEmailQueue({ batchSize = DEFAULT_BATCH_SIZE } = {}) {
  if (isProcessing || !AppDataSource.isInitialized) return { processed: 0, skipped: true };
  isProcessing = true;
  let processed = 0;
  const lock = AppDataSource.createQueryRunner();
  let acquired = false;
  try {
    await lock.connect();
    const [row] = await lock.query("SELECT GET_LOCK('technovation_email_delivery', 0) AS acquired");
    acquired = Number(row?.acquired) === 1;
    if (!acquired) return { processed: 0, skipped: true };
    await recoverStaleJobs();
    while (processed < batchSize) {
      const job = await claimNextJob();
      if (!job) break;
      const startedAt = Date.now();
      try {
        const response = await deliverEmail({
          to: job.recipientEmail,
          subject: job.subject,
          htmlBody: job.htmlBody,
        });
        await markJobSent(job, response);
      } catch (error) {
        console.error(`[Email queue] Error enviando correo ${job.ID}:`, error.message);
        await markJobFailed(job, error);
      } finally {
        // Keep the shared lock across bulk attempts, including batch boundaries.
        if (job.idempotencyKey?.startsWith('bulkqr:')) {
          const remaining = 1000 - (Date.now() - startedAt);
          if (remaining > 0) await new Promise(resolve => setTimeout(resolve, remaining));
        }
      }
      processed += 1;
    }
    return { processed, skipped: false };
  } finally {
    try { if (acquired) await lock.query("SELECT RELEASE_LOCK('technovation_email_delivery')"); }
    finally { try { await lock.release(); } finally { isProcessing = false; } }
  }
}

function startEmailQueueWorker({ intervalMs = Number(process.env.EMAIL_QUEUE_INTERVAL_MS) || DEFAULT_INTERVAL_MS, batchSize = Number(process.env.EMAIL_QUEUE_BATCH_SIZE) || DEFAULT_BATCH_SIZE } = {}) {
  if (workerActive) return workerTimer;
  workerActive = true;
  const run = async () => {
    let processed = 0;
    try { ({ processed } = await processEmailQueue({ batchSize })); }
    catch (error) { console.error('[Email queue] Worker error:', error.message); }
    if (workerActive) workerTimer = setTimeout(run, processed ? 0 : intervalMs);
  };
  run();
  console.log(`[Email queue] Worker iniciado (cada ${intervalMs} ms, lote ${batchSize})`);
  return workerTimer;
}

function stopEmailQueueWorker() {
  workerActive = false;
  if (workerTimer) clearTimeout(workerTimer);
  workerTimer = null;
}

module.exports = {
  enqueueEmail, enqueueEmailOnce, recordSkippedEmail, processEmailQueue, startEmailQueueWorker, stopEmailQueueWorker,
  normalizeEmail, uniqueEmails, retryDelay, recoverStaleJobs,
};
