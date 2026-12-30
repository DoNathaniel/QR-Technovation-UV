'use strict';
const { EntitySchema } = require('typeorm');

module.exports = new EntitySchema({
  name: 'Site', tableName: 'sites',
  columns: {
    ID: { type: 'int', primary: true, generated: true },
    code: { type: 'varchar', length: 32 },
    nombre: { type: 'varchar', length: 100 },
  },
  indices: [{ name: 'code', columns: ['code'], unique: true }],
});
