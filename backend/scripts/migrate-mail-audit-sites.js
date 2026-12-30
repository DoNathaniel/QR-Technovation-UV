'use strict';
require('dotenv').config();
const mysql = require('mysql2/promise');
const BACKFILL_QUERY = `UPDATE audit_mail AS mail
      LEFT JOIN students AS student ON student.ID = COALESCE(mail.studentID, CASE WHEN mail.relatedEntityType = 'Student' THEN mail.relatedEntityID END)
      LEFT JOIN mentor_attendance AS mentor ON mail.relatedEntityType = 'MentorAttendance' AND mentor.ID = mail.relatedEntityID
      LEFT JOIN team_checklist_run_items AS item ON mail.relatedEntityType = 'TeamChecklistRunItem' AND item.ID = mail.relatedEntityID
      LEFT JOIN teams AS team ON team.ID = COALESCE(item.teamID, CASE WHEN mail.relatedEntityType = 'TeamChecklist' THEN mail.relatedEntityID END)
      SET mail.siteID = COALESCE(student.siteID, mentor.siteID, team.siteID, ?)
      WHERE mail.siteID IS NULL`;

async function migrate(connection) {
  const [[lock]] = await connection.query("SELECT GET_LOCK('technovation_sites_migration', 0) AS acquired");
  if (Number(lock.acquired) !== 1) throw new Error('Otra migración de sedes está en ejecución.');
  try {
    await connection.query('CREATE TABLE IF NOT EXISTS app_migrations (name VARCHAR(100) PRIMARY KEY, completedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
    const [done] = await connection.execute('SELECT name FROM app_migrations WHERE name = ?', ['mail_audit_sites_v1']);
    if (done.length) return { alreadyApplied: true };
    const [sites] = await connection.execute('SELECT ID FROM sites WHERE code = ?', ['casa_central']);
    if (!sites.length) throw new Error('Ejecuta primero las migraciones de sedes.');
    const [columns] = await connection.execute('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?', ['audit_mail', 'siteID']);
    if (!columns.length) await connection.query('ALTER TABLE audit_mail ADD COLUMN siteID INT NULL');
    await connection.execute(BACKFILL_QUERY, [sites[0].ID]);
    const [indices] = await connection.execute('SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=?', ['audit_mail', 'IDX_audit_mail_site']);
    if (!indices.length) await connection.query('CREATE INDEX IDX_audit_mail_site ON audit_mail (siteID)');
    await connection.execute('INSERT INTO app_migrations (name) VALUES (?)', ['mail_audit_sites_v1']);
    return { alreadyApplied: false };
  } finally { await connection.query("SELECT RELEASE_LOCK('technovation_sites_migration')"); }
}

async function main() {
  const connection = await mysql.createConnection({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: process.env.DB_NAME || 'asistencia_db' });
  try { console.log((await migrate(connection)).alreadyApplied ? 'La migración ya estaba aplicada.' : 'Migración de auditoría completada.'); }
  finally { await connection.end(); }
}
if (require.main === module) main().catch(error => { console.error('Error en migración:', error.message); process.exitCode = 1; });
module.exports = { migrate, BACKFILL_QUERY };
