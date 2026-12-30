'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { AppDataSource } = require('../src/database/data-source');
const Guardian = require('../src/entities/Guardian');
const SeasonSite = require('../src/entities/SeasonSite');
const { guardianSiteScope } = require('../src/middleware/guardianSiteScope');
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test('guardian operations require an accessible record and season', async () => {
  const original = AppDataSource.getRepository;
  AppDataSource.getRepository = schema => {
    if (schema === Guardian) return { findOne: async ({ where }) => where.ID === 4 ? { ID: 4, siteID: 2, seasonID: 3 } : null };
    if (schema === SeasonSite) return { findOne: async ({ where }) => where.seasonID === 3 && where.siteID === 2 ? where : null };
    throw new Error('Unexpected repository');
  };
  const base = { siteScope: { selectedSiteID: 2, visibleSiteIDs: [2], seasonIDs: [3] }, query: {}, method: 'GET', path: '/4', body: {} };
  try {
    let passed = false;
    await guardianSiteScope(base, response(), () => { passed = true; });
    assert.equal(passed, true);
    const forbidden = response(); await guardianSiteScope({ ...base, path: '/5' }, forbidden, () => assert.fail());
    assert.equal(forbidden.statusCode, 404);
    const otherSeason = response(); await guardianSiteScope({ ...base, path: '/4/students', query: { seasonID: 4 } }, otherSeason, () => assert.fail());
    assert.equal(otherSeason.statusCode, 403);
  } finally { AppDataSource.getRepository = original; }
});
