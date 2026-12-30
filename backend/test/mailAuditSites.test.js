'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { AppDataSource } = require('../src/database/data-source');
const { enqueueEmail, recordSkippedEmail } = require('../src/services/emailQueueService');
const { getById } = require('../src/controllers/mailAuditController');

test('queued and skipped email records retain the originating site', async () => {
  const original = AppDataSource.getRepository;
  const saved = [];
  AppDataSource.getRepository = () => ({ create: value => value, save: async value => { saved.push(value); return value; } });
  try {
    const data = { recipientEmail: 'demo@example.invalid', subject: 'Prueba', htmlBody: 'Contenido', siteID: 2 };
    await enqueueEmail(data);
    await recordSkippedEmail(data);
    assert.deepEqual(saved.map(item => item.siteID), [2, 2]);
    assert.equal(saved[1].status, 'skipped_unsubscribed');
  } finally { AppDataSource.getRepository = original; }
});

test('audit detail fails closed when the record belongs to another site', async () => {
  const original = AppDataSource.getRepository;
  let where;
  AppDataSource.getRepository = () => ({ findOne: async options => { where = options.where; return null; } });
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
  try {
    await getById({ params: { id: '8' }, siteScope: { selectedSiteCode: 'san_felipe', visibleSiteIDs: [2], seasonIDs: [3] } }, res);
    assert.equal(res.statusCode, 404);
    assert.equal(where.length, 1);
    assert.deepEqual(where[0].siteID.value, [2]);
  } finally { AppDataSource.getRepository = original; }
});
