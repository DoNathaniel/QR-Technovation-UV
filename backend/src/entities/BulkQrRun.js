'use strict';
const { EntitySchema } = require('typeorm');

module.exports = new EntitySchema({
  name: 'BulkQrRun', tableName: 'bulk_qr_runs',
  columns: {
    ID: { type: 'int', primary: true, generated: true },
    createdByUserID: { type: 'int' },
    requestKey: { type: 'varchar', length: 80, unique: true },
    seasonID: { type: 'int' },
    siteIDs: { type: 'json' },
    destino: { type: 'varchar', length: 20 },
    generateMissing: { type: 'boolean', default: false },
    createdAt: { type: 'timestamp', createDate: true },
  },
  indices: [{ name: 'IDX_bulk_qr_run_owner', columns: ['createdByUserID', 'seasonID'] }],
});
