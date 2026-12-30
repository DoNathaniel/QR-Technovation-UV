'use strict';
const { EntitySchema } = require('typeorm');

module.exports = new EntitySchema({
  name: 'BulkQrItem', tableName: 'bulk_qr_items',
  columns: {
    ID: { type: 'int', primary: true, generated: true },
    runID: { type: 'int' },
    studentID: { type: 'int' },
    siteID: { type: 'int' },
    studentName: { type: 'varchar', length: 210 },
    recipients: { type: 'json' },
    status: { type: 'enum', enum: ['pending', 'processing', 'queued', 'skipped', 'failed'], default: 'pending' },
    detail: { type: 'varchar', length: 500, nullable: true },
    startedAt: { type: 'datetime', nullable: true },
    updatedAt: { type: 'timestamp', updateDate: true },
  },
  indices: [{ name: 'IDX_bulk_qr_item_run', columns: ['runID'] }, { name: 'IDX_bulk_qr_item_status', columns: ['status'] }],
});
