'use strict';
require('dotenv').config();
const mysql = require('mysql2/promise');

async function migrate(connection) {
  const [[lock]] = await connection.query("SELECT GET_LOCK('technovation_sites_migration', 0) AS acquired");
  if (Number(lock.acquired) !== 1) throw new Error('Otra migración de sedes está en ejecución.');
  try {
    await connection.query('CREATE TABLE IF NOT EXISTS app_migrations (name VARCHAR(100) PRIMARY KEY, completedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
    const [done] = await connection.execute('SELECT name FROM app_migrations WHERE name = ?', ['mentor_attendance_sites_v1']);
    if (done.length) return false;
    const [sites] = await connection.execute('SELECT ID FROM sites WHERE code = ?', ['casa_central']);
    if (!sites.length) throw new Error('Ejecuta primero la migración inicial de sedes.');
    const [columns] = await connection.execute('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?', ['mentor_attendance', 'siteID']);
    if (!columns.length) await connection.query('ALTER TABLE mentor_attendance ADD COLUMN siteID INT NULL');
    await connection.execute('UPDATE mentor_attendance SET siteID = ? WHERE siteID IS NULL', [sites[0].ID]);
    const [constraints] = await connection.execute('SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME=? AND CONSTRAINT_NAME=?', ['mentor_attendance', 'FK_mentor_attendance_site']);
    if (!constraints.length) await connection.query('ALTER TABLE mentor_attendance ADD CONSTRAINT FK_mentor_attendance_site FOREIGN KEY (siteID) REFERENCES sites(ID) ON DELETE RESTRICT');
    await connection.execute('INSERT INTO app_migrations (name) VALUES (?)', ['mentor_attendance_sites_v1']);
    return true;
  } finally { await connection.query("SELECT RELEASE_LOCK('technovation_sites_migration')"); }
}

async function main() {
  const connection = await mysql.createConnection({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306), user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: process.env.DB_NAME || 'asistencia_db' });
  try { console.log(await migrate(connection) ? 'Migración completada.' : 'La migración ya estaba aplicada.'); }
  finally { await connection.end(); }
}
if (require.main === module) main().catch(error => { console.error('Error en migración:', error.message); process.exitCode = 1; });
module.exports = { migrate };
