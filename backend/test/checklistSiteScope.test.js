'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { AppDataSource } = require('../src/database/data-source');
const Team = require('../src/entities/Team');
const { checklistSiteScope } = require('../src/middleware/checklistSiteScope');
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test('checklist access validates team and blocks unscoped bulk runs', async () => {
  const original = AppDataSource.getRepository;
  AppDataSource.getRepository = schema => {
    if (schema === Team) return { findOne: async ({ where }) => where.ID === 4 ? { ID: 4, siteID: 2, seasonID: 3 } : null };
    throw new Error('Unexpected repository');
  };
  const req = { path: '/4', body: {}, query: {}, siteScope: { selectedSiteCode: 'san_felipe', visibleSiteIDs: [2], seasonIDs: [3] } };
  try {
    let passed = false; await checklistSiteScope(req, response(), () => { passed = true; }); assert.equal(passed, true);
    const foreign = response(); await checklistSiteScope({ ...req, path: '/5' }, foreign, () => assert.fail()); assert.equal(foreign.statusCode, 404);
    const bulk = response(); await checklistSiteScope({ ...req, path: '/verify-all', body: { seasonID: 3 } }, bulk, () => assert.fail()); assert.equal(bulk.statusCode, 503);
    const centralOnly = response(); await checklistSiteScope({ ...req, path: '/verify-all', body: { seasonID: 3 }, siteScope: { ...req.siteScope, selectedSiteCode: 'casa_central', hasCrossSiteAccess: false } }, centralOnly, () => assert.fail()); assert.equal(centralOnly.statusCode, 503);
    const season = response(); await checklistSiteScope({ ...req, path: '/', query: { seasonID: 4 } }, season, () => assert.fail()); assert.equal(season.statusCode, 403);
  } finally { AppDataSource.getRepository = original; }
});
