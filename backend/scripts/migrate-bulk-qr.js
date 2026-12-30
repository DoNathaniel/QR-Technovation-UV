'use strict';
require('dotenv').config();
require('reflect-metadata');
const { Table } = require('typeorm');
const { AppDataSource } = require('../src/database/data-source');
const Run = require('../src/entities/BulkQrRun');
const Item = require('../src/entities/BulkQrItem');

async function main() {
  AppDataSource.setOptions({ synchronize: false });
  await AppDataSource.initialize();
  const runner = AppDataSource.createQueryRunner();
  let acquired = false;
  try {
    await runner.connect();
    const [lock] = await runner.query("SELECT GET_LOCK('technovation_bulk_qr_migration', 0) AS acquired");
    acquired = Number(lock?.acquired) === 1;
    if (!acquired) throw new Error('Otra migración está en ejecución.');
    for (const schema of [Run, Item]) {
      const metadata = AppDataSource.getMetadata(schema);
      if (!await runner.hasTable(metadata.tableName)) {
        await runner.createTable(Table.create(metadata, AppDataSource.driver), true, false);
        console.log(`Tabla ${metadata.tableName} creada.`);
      } else console.log(`Tabla ${metadata.tableName} ya existe.`);
    }
  } finally {
    try { if (acquired) await runner.query("SELECT RELEASE_LOCK('technovation_bulk_qr_migration')"); }
    finally { await runner.release(); await AppDataSource.destroy(); }
  }
}
main().catch(error => { console.error('Error en migración de QR masivo:', error.message); process.exitCode = 1; });
