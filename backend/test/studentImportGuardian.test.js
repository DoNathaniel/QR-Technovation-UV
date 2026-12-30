'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const { AppDataSource } = require('../src/database/data-source');
const Student = require('../src/entities/Student');
const Guardian = require('../src/entities/Guardian');
const Season = require('../src/entities/Season');
const SeasonSite = require('../src/entities/SeasonSite');
const controller = require('../src/controllers/studentImportController');

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

function workbook(guardianHeaders, guardianValues) {
  const headers = ['Primer Nombre', 'Apellido 1', 'Correo alumna', 'RUT alumna', 'CATEGORÍA', 'Nombre apoderado', ...guardianHeaders, 'Correo apoderado', 'RUT apoderado'];
  const values = ['Ana', 'Estudiante', 'alumna@example.test', '12.345.678-5', 'Junior', 'María', ...guardianValues, 'apoderado@example.test', '11.111.111-1'];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([headers, values]), 'Confirmadas');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}

test('importa el apellido del apoderado y conserva compatibilidad con encabezados anteriores', async () => {
  const originalRepo = AppDataSource.getRepository;
  const originalTransaction = AppDataSource.transaction;
  const originalKey = process.env.SENSITIVE_DATA_ENCRYPTION_KEY;
  process.env.SENSITIVE_DATA_ENCRYPTION_KEY = Buffer.alloc(32, 1).toString('base64');
  const guardians = [];
  const students = [];
  const repo = schema => {
    if (schema === SeasonSite) return { findOne: async () => ({ seasonID: 3, siteID: 2 }) };
    if (schema === Season) return { findOne: async () => ({ ID: 3 }) };
    if (schema === Student) return { find: async () => [], create: value => value, save: async value => { students.push(value); return value; } };
    if (schema === Guardian) return { create: value => value, save: async value => { guardians.push(value); return { ...value, ID: guardians.length }; } };
    throw new Error('Repositorio inesperado');
  };
  AppDataSource.getRepository = repo;
  AppDataSource.transaction = callback => callback({ getRepository: repo });
  const scope = { selectedSiteID: 2, seasonIDs: [3] };
  try {
    for (const [headers, values, expected] of [
      [['Apellido apoderado'], ['Pérez'], 'Pérez'],
      [['Apellido 1'], ['Soto'], 'Soto'],
      [['Apellido 1.1'], ['Rojas'], 'Rojas'],
      [['Apellido 1', 'Apellido apoderado'], ['Anterior', 'Preferido'], 'Preferido'],
    ]) {
      const preview = response();
      await controller.preview({ query: { seasonID: '3' }, body: workbook(headers, values), user: { id: 1 }, siteScope: scope }, preview);
      assert.equal(preview.statusCode, 200);
      assert.equal(preview.body.invalid, 0, JSON.stringify(preview.body.rows));
      assert.equal(preview.body.rows[0].guardianNombre, `María ${expected}`);
      const commit = response();
      await controller.commit({ body: { token: preview.body.token }, user: { id: 1 }, siteScope: scope }, commit);
      assert.equal(commit.statusCode, 201);
      assert.equal(guardians.at(-1).apellidos, expected);
      assert.equal(guardians.at(-1).siteID, 2);
      assert.equal(students.at(-1).datosApoderado.apellidos, expected);
    }
  } finally {
    AppDataSource.getRepository = originalRepo;
    AppDataSource.transaction = originalTransaction;
    if (originalKey === undefined) delete process.env.SENSITIVE_DATA_ENCRYPTION_KEY;
    else process.env.SENSITIVE_DATA_ENCRYPTION_KEY = originalKey;
  }
});
