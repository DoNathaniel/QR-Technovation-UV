'use strict';
const { EntitySchema } = require('typeorm');

const MentorAttendanceSchema = new EntitySchema({
  name: 'MentorAttendance',
  tableName: 'mentor_attendance',
  columns: {
    ID: { type: 'int', primary: true, generated: true },
    tipo: { type: 'enum', enum: ['entrada', 'salida'] },
    fecha: { type: 'date' },
    hora: { type: 'time' },
    seasonID: { type: 'int' },
    siteID: { type: 'int', nullable: true },
    seasonDateID: { type: 'int', nullable: true },
    esFechaPlanificada: { type: 'boolean', default: false },
    mentorID: { type: 'int' },
    scannedByUserID: { type: 'int' },
    metodo: { type: 'varchar', length: 20, default: 'qr' },
    emailSent: { type: 'boolean', default: false },
    createdAt: { type: 'timestamp', createDate: true },
  },
  relations: {
    site: { type: 'many-to-one', target: 'Site', joinColumn: { name: 'siteID', foreignKeyConstraintName: 'FK_mentor_attendance_site' }, nullable: true, onDelete: 'RESTRICT' },
    mentor: {
      type: 'many-to-one', target: 'User', joinColumn: { name: 'mentorID' }, onDelete: 'CASCADE',
    },
    scannedBy: {
      type: 'many-to-one', target: 'User', joinColumn: { name: 'scannedByUserID' }, onDelete: 'RESTRICT',
    },
    seasonDate: {
      type: 'many-to-one', target: 'SeasonDate', joinColumn: { name: 'seasonDateID' }, onDelete: 'SET NULL', nullable: true,
    },
  },
});

module.exports = MentorAttendanceSchema;
