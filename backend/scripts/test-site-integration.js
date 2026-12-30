'use strict';
// Development-only integration test. Every database change is rolled back.
require('dotenv').config({ quiet: true });
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const { AppDataSource } = require('../src/database/data-source');
const { createSiteSafetyGate } = require('../src/utils/siteSafetyGate');
const { BACKFILL_QUERY } = require('./migrate-mail-audit-sites');

async function main() {
  const host = process.env.DB_HOST || 'localhost';
  const database = process.env.DB_NAME || '';
  if (!['localhost', '127.0.0.1', '::1'].includes(host) || !/(?:^|[_-])dev(?:$|[_-])/i.test(database)) throw new Error('Esta prueba solo admite una base local cuyo nombre identifique desarrollo.');
  AppDataSource.setOptions({ synchronize: false });
  await AppDataSource.initialize();
  const runner = AppDataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  const originalRepository = AppDataSource.getRepository;
  let server;
  try {
    const [central] = await runner.query("SELECT ID FROM sites WHERE code='casa_central'");
    const [sf] = await runner.query("SELECT ID FROM sites WHERE code='san_felipe'");
    if (!central || !sf) throw new Error('Faltan sedes para esta verificación.');
    const [student] = await runner.query('SELECT ID, seasonID FROM students WHERE siteID = ? LIMIT 1', [central.ID]);
    const [user] = await runner.query('SELECT ID FROM users LIMIT 1');
    if (!central || !sf || !student || !user) throw new Error('Faltan registros de prueba para esta verificación.');
    const [centralUser] = await runner.query('SELECT userID FROM user_sites WHERE siteID=? AND userID<>? LIMIT 1', [central.ID, user.ID]);
    await runner.query('UPDATE users SET rol=?, temporadas=? WHERE ID=?', ['admin', String(student.seasonID), user.ID]);
    await runner.query('DELETE FROM user_sites WHERE userID=?', [user.ID]);
    await runner.query('INSERT INTO user_sites (userID,siteID) VALUES (?,?)', [user.ID, sf.ID]);
    await runner.query('INSERT IGNORE INTO season_sites (seasonID,siteID) VALUES (?,?)', [student.seasonID, sf.ID]);
    const inserted = await runner.query('INSERT INTO students (nombres,apellidos,categoria,seasonID,siteID) VALUES (?,?,?,?,?)', ['Prueba', 'Temporal', 'Beginner', student.seasonID, sf.ID]);
    const date = await runner.query('INSERT INTO season_dates (fecha,seasonID) VALUES (?,?)', ['2099-11-30', student.seasonID]);
    await runner.query('INSERT INTO attendance (tipo,hora,studentID,seasonDateID,userID) VALUES (?,?,?,?,?),(?,?,?,?,?)', ['entrada', '09:00:00', inserted.insertId, date.insertId, user.ID, 'entrada', '09:00:00', student.ID, date.insertId, user.ID]);
    await runner.query('INSERT INTO mentor_attendance (tipo,fecha,hora,seasonID,mentorID,scannedByUserID,siteID) VALUES (?,?,?,?,?,?,?),(?,?,?,?,?,?,?)', ['entrada', '2099-11-30', '09:00:00', student.seasonID, user.ID, user.ID, sf.ID, 'entrada', '2099-11-30', '09:00:00', student.seasonID, user.ID, user.ID, central.ID]);
    const auditSF = await runner.query('INSERT INTO audit_mail (recipientEmail,subject,htmlBody,category,status,siteID) VALUES (?,?,?,?,?,?)', ['test-sf@example.invalid', 'Prueba SF', 'prueba', 'prueba_sede_sf', 'sent', sf.ID]);
    const auditCC = await runner.query('INSERT INTO audit_mail (recipientEmail,subject,htmlBody,category,status,siteID) VALUES (?,?,?,?,?,?)', ['test-cc@example.invalid', 'Prueba CC', 'prueba', 'prueba_sede_cc', 'sent', central.ID]);
    const auditUnknown = await runner.query('INSERT INTO audit_mail (recipientEmail,subject,htmlBody,category,status,siteID) VALUES (?,?,?,?,?,NULL)', ['test-null@example.invalid', 'Prueba sin sede', 'prueba', 'prueba_sede_null', 'sent']);
    AppDataSource.getRepository = runner.manager.getRepository.bind(runner.manager);
    const app = express();
    app.use(express.json());
    app.use('/api', createSiteSafetyGate(AppDataSource));
    app.use('/api/students', require('../src/routes/students'));
    app.use('/api/teams', require('../src/routes/teams'));
    app.use('/api/attendance', require('../src/routes/attendance'));
    app.use('/api/mentor-attendance', require('../src/routes/mentorAttendance'));
    app.use('/api/users', require('../src/routes/users'));
    app.use('/api/admin/mail-audit', require('../src/routes/mailAudit'));
    server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)); });
    const base = `http://127.0.0.1:${server.address().port}/api`;
    const token = jwt.sign({ id: user.ID, rol: 'admin', temporadas: [student.seasonID] }, process.env.JWT_SECRET || 'secret_key');
    const headers = { Authorization: `Bearer ${token}`, 'X-Site-ID': String(sf.ID), 'Content-Type': 'application/json' };
    const list = await fetch(`${base}/students?seasonID=${student.seasonID}`, { headers });
    assert.equal(list.status, 200);
    const students = await list.json();
    assert.ok(students.some(item => item.ID === inserted.insertId));
    assert.ok(students.every(item => item.siteID === sf.ID));
    const centralStudent = await fetch(`${base}/students/${student.ID}`, { headers });
    assert.equal(centralStudent.status, 404);
    const centralAttendance = await fetch(`${base}/attendance/student/${student.ID}`, { headers });
    assert.equal(centralAttendance.status, 404);
    const sfAttendance = await fetch(`${base}/attendance/date/2099-11-30?seasonID=${student.seasonID}`, { headers });
    assert.equal(sfAttendance.status, 200);
    const sfRecords = await sfAttendance.json();
    assert.equal(sfRecords.length, 1);
    assert.equal(sfRecords[0].studentID, inserted.insertId);
    for (const expected of ['salida', 'entrada']) {
      const scan = await fetch(`${base}/attendance`, { method: 'POST', headers, body: JSON.stringify({ studentID: inserted.insertId, userID: centralUser?.userID || user.ID, fecha: '2099-11-30' }) });
      assert.equal(scan.status, 201, 'Registro de asistencia por QR');
      const result = await scan.json();
      assert.equal(result.tipo, expected);
      assert.equal(result.userID, user.ID);
    }
    const mentorAttendance = await fetch(`${base}/mentor-attendance?fecha=2099-11-30&seasonID=${student.seasonID}`, { headers });
    assert.equal(mentorAttendance.status, 200);
    const mentorRecords = await mentorAttendance.json();
    assert.equal(mentorRecords.length, 1);
    assert.equal(mentorRecords[0].siteID, sf.ID);
    const forged = await fetch(`${base}/students`, { headers: { ...headers, 'X-Site-ID': String(central.ID) } });
    assert.equal(forged.status, 403);
    const users = await fetch(`${base}/users?seasonID=${student.seasonID}`, { headers });
    assert.equal(users.status, 200, 'Listado de usuarios por sede');
    assert.ok((await users.json()).every(item => item.siteIDs.every(id => id === sf.ID)));
    if (centralUser) {
      const otherUser = await fetch(`${base}/users/${centralUser.userID}`, { method: 'PUT', headers, body: '{}' });
      assert.ok([403, 404].includes(otherUser.status), 'El administrador no debe modificar a un usuario de otra sede');
    }
    const auditList = await fetch(`${base}/admin/mail-audit?category=prueba_sede_sf`, { headers });
    assert.equal(auditList.status, 200);
    assert.deepEqual((await auditList.json()).data.map(row => row.ID), [auditSF.insertId]);
    const auditOther = await fetch(`${base}/admin/mail-audit/${auditCC.insertId}`, { headers });
    assert.equal(auditOther.status, 404);
    const auditUnclassified = await fetch(`${base}/admin/mail-audit/${auditUnknown.insertId}`, { headers });
    assert.equal(auditUnclassified.status, 404);
    const auditFilters = await fetch(`${base}/admin/mail-audit/filters`, { headers });
    const categories = (await auditFilters.json()).categories;
    assert.ok(categories.includes('prueba_sede_sf'));
    assert.ok(!categories.includes('prueba_sede_cc'));
    const team = await fetch(`${base}/teams`, { method: 'POST', headers, body: JSON.stringify({ nombre: 'Equipo temporal', seasonID: student.seasonID, categoria: 'Beginner', ods: 'ODS1' }) });
    assert.equal(team.status, 200);
    const teamData = await team.json();
    assert.equal(teamData.siteID, sf.ID);
    const assignment = await fetch(`${base}/teams/assign-student`, { method: 'POST', headers, body: JSON.stringify({ teamID: teamData.ID, studentID: inserted.insertId, seasonID: student.seasonID }) });
    assert.equal(assignment.status, 200);
    const crossAssignment = await fetch(`${base}/teams/assign-student`, { method: 'POST', headers, body: JSON.stringify({ teamID: teamData.ID, studentID: student.ID, seasonID: student.seasonID }) });
    assert.equal(crossAssignment.status, 404);
    const auditToMigrate = await runner.query('INSERT INTO audit_mail (recipientEmail,subject,htmlBody,category,status,studentID,siteID) VALUES (?,?,?,?,?,?,NULL)', ['test-migrate@example.invalid', 'Prueba migración', 'prueba', 'prueba_migracion', 'sent', inserted.insertId]);
    await runner.query(BACKFILL_QUERY, [central.ID]);
    const [migratedMail] = await runner.query('SELECT siteID FROM audit_mail WHERE ID=?', [auditToMigrate.insertId]);
    const [migratedUnknown] = await runner.query('SELECT siteID FROM audit_mail WHERE ID=?', [auditUnknown.insertId]);
    assert.equal(migratedMail.siteID, sf.ID);
    assert.equal(migratedUnknown.siteID, central.ID);
    await runner.query('INSERT INTO user_sites (userID,siteID) VALUES (?,?)', [user.ID, central.ID]);
    const centralView = await fetch(`${base}/students?seasonID=${student.seasonID}`, { headers: { ...headers, 'X-Site-ID': String(central.ID) } });
    assert.equal(centralView.status, 200);
    const centralRows = await centralView.json();
    assert.ok(centralRows.some(item => item.ID === inserted.insertId));
    assert.ok(centralRows.some(item => item.ID === student.ID));
    for (const id of [auditSF.insertId, auditCC.insertId, auditUnknown.insertId]) {
      const audit = await fetch(`${base}/admin/mail-audit/${id}`, { headers: { ...headers, 'X-Site-ID': String(central.ID) } });
      assert.equal(audit.status, 200);
    }
    const centralAttendanceList = await fetch(`${base}/attendance/date/2099-11-30?seasonID=${student.seasonID}`, { headers: { ...headers, 'X-Site-ID': String(central.ID) } });
    assert.equal((await centralAttendanceList.json()).length, 4);
    const sfView = await fetch(`${base}/students?seasonID=${student.seasonID}`, { headers });
    assert.ok((await sfView.json()).every(item => item.siteID === sf.ID));
    console.log('Sedes: aislamiento, asistencia, equipos y auditoría verificados; Casa Central ve ambas sedes.');
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    AppDataSource.getRepository = originalRepository;
    await runner.rollbackTransaction();
    await runner.release();
    await AppDataSource.destroy();
    console.log('Los datos temporales se revirtieron.');
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
