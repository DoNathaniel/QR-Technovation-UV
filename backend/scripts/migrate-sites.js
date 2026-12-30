'use strict';

// Run once while the application is stopped. MySQL DDL commits implicitly, so
// each operation is restartable and the completion marker is written last.
require('dotenv').config();
const mysql = require('mysql2/promise');

async function migrate(connection) {
  const [[lock]] = await connection.query("SELECT GET_LOCK('technovation_sites_migration', 0) AS acquired");
  if (Number(lock.acquired) !== 1) throw new Error('Otra migración de sedes está en ejecución.');
  try {
    await connection.query('CREATE TABLE IF NOT EXISTS app_migrations (name VARCHAR(100) PRIMARY KEY, completedAt TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB');
    const [completed] = await connection.execute('SELECT name FROM app_migrations WHERE name = ?', ['sites_v1']);
    if (completed.length) return { alreadyApplied: true };

    await connection.query("CREATE TABLE IF NOT EXISTS sites (ID INT NOT NULL AUTO_INCREMENT PRIMARY KEY, code VARCHAR(32) NOT NULL UNIQUE, nombre VARCHAR(100) NOT NULL) ENGINE=InnoDB");
    await connection.query("INSERT INTO sites (code, nombre) VALUES ('casa_central', 'Casa Central'), ('san_felipe', 'San Felipe') ON DUPLICATE KEY UPDATE code = VALUES(code)");
    const [[central]] = await connection.execute('SELECT ID FROM sites WHERE code = ?', ['casa_central']);

    await connection.query('CREATE TABLE IF NOT EXISTS season_sites (seasonID INT NOT NULL, siteID INT NOT NULL, PRIMARY KEY (seasonID, siteID), CONSTRAINT FK_season_sites_season FOREIGN KEY (seasonID) REFERENCES seasons(ID) ON DELETE CASCADE, CONSTRAINT FK_season_sites_site FOREIGN KEY (siteID) REFERENCES sites(ID) ON DELETE RESTRICT) ENGINE=InnoDB');
    await connection.query('CREATE TABLE IF NOT EXISTS user_sites (userID INT NOT NULL, siteID INT NOT NULL, PRIMARY KEY (userID, siteID), CONSTRAINT FK_user_sites_user FOREIGN KEY (userID) REFERENCES users(ID) ON DELETE CASCADE, CONSTRAINT FK_user_sites_site FOREIGN KEY (siteID) REFERENCES sites(ID) ON DELETE RESTRICT) ENGINE=InnoDB');

    for (const table of ['teams', 'students', 'guardians']) {
      const [columns] = await connection.execute('SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, 'siteID']);
      if (!columns.length) await connection.query(`ALTER TABLE \`${table}\` ADD COLUMN siteID INT NULL`);
      await connection.execute(`UPDATE \`${table}\` SET siteID = ? WHERE siteID IS NULL`, [central.ID]);
      const [constraints] = await connection.execute('SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?', [table, `FK_${table}_site`]);
      if (!constraints.length) await connection.query(`ALTER TABLE \`${table}\` ADD CONSTRAINT \`FK_${table}_site\` FOREIGN KEY (siteID) REFERENCES sites(ID) ON DELETE RESTRICT`);
    }
    await connection.execute('INSERT IGNORE INTO season_sites (seasonID, siteID) SELECT ID, ? FROM seasons', [central.ID]);
    await connection.execute('INSERT IGNORE INTO user_sites (userID, siteID) SELECT ID, ? FROM users', [central.ID]);
    await connection.execute('INSERT INTO app_migrations (name) VALUES (?)', ['sites_v1']);
    return { alreadyApplied: false };
  } finally {
    await connection.query("SELECT RELEASE_LOCK('technovation_sites_migration')");
  }
}

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'asistencia_db',
  });
  try {
    const result = await migrate(connection);
    console.log(result.alreadyApplied ? 'La migración de sedes ya estaba aplicada.' : 'Migración de sedes completada.');
  } finally {
    await connection.end();
  }
}

if (require.main === module) main().catch(error => { console.error('Error en migración de sedes:', error.message); process.exitCode = 1; });
module.exports = { migrate };
