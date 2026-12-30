'use strict';
const { EntitySchema } = require('typeorm');

const GuardianSchema = new EntitySchema({
  name: 'Guardian',
  tableName: 'guardians',
  columns: {
    ID: {
      type: 'int',
      primary: true,
      generated: true,
    },
    nombres: {
      type: 'varchar',
      length: 100,
    },
    apellidos: {
      type: 'varchar',
      length: 100,
    },
    email: {
      type: 'varchar',
      length: 255,
      nullable: true,
    },
    emailEncrypted: { type: 'text', nullable: true },
    emailHash: { type: 'varchar', length: 64, nullable: true },
    telefono: {
      type: 'varchar',
      length: 20,
      nullable: true,
    },
    rut: {
      type: 'varchar',
      length: 20,
      nullable: true,
    },
    rutEncrypted: { type: 'text', nullable: true },
    rutHash: { type: 'varchar', length: 64, nullable: true },
    seasonID: {
      type: 'int',
    },
    siteID: { type: 'int', nullable: true },
    createdAt: {
      type: 'timestamp',
      createDate: true,
    },
    updatedAt: {
      type: 'timestamp',
      updateDate: true,
    },
  },
  relations: {
    site: { type: 'many-to-one', target: 'Site', joinColumn: { name: 'siteID', foreignKeyConstraintName: 'FK_guardians_site' }, nullable: true, onDelete: 'RESTRICT' },
    estudiantes: {
      type: 'one-to-many',
      target: 'Student',
      inverseSide: 'guardian',
    },
  },
});

module.exports = GuardianSchema;
