'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { createSiteSafetyGate } = require('../src/utils/siteSafetyGate');

test('unscoped legacy data is blocked for San Felipe and forged site selections', async () => {
  const data = [{ siteID: 2, site: { ID: 2, code: 'san_felipe' } }];
  const gate = createSiteSafetyGate({ getRepository: () => ({ find: async () => data }) });
  const token = jwt.sign({ id: 9 }, process.env.JWT_SECRET || 'secret_key');
  const makeRes = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
  const req = { method: 'GET', path: '/attendance/stats', headers: { authorization: `Bearer ${token}` } };
  let next = false;
  const blocked = makeRes(); await gate(req, blocked, () => { next = true; });
  assert.equal(blocked.statusCode, 503); assert.equal(next, false);
  const forged = makeRes(); await gate({ ...req, headers: { ...req.headers, 'x-site-id': '1' } }, forged, () => { next = true; });
  assert.equal(forged.statusCode, 403); assert.equal(next, false);
  const safe = makeRes(); await gate({ ...req, path: '/sites/mine' }, safe, () => { next = true; });
  assert.equal(next, true);
});
