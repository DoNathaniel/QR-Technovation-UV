'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { AppDataSource } = require('../src/database/data-source');
const Student = require('../src/entities/Student');
const SeasonSite = require('../src/entities/SeasonSite');
const { studentSiteScope } = require('../src/middleware/studentSiteScope');
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test('student access validates the site, season and selected site activation', async () => {
  const original = AppDataSource.getRepository;
  AppDataSource.getRepository = schema => {
    if (schema === Student) return { findOne: async ({ where }) => where.ID === 7 ? { ID: 7, siteID: 2, seasonID: 3 } : null };
    if (schema === SeasonSite) return { findOne: async ({ where }) => where.seasonID === 3 && where.siteID === 2 ? where : null };
    throw new Error('Unexpected repository');
  };
  const base = { siteScope: { selectedSiteID: 2, visibleSiteIDs: [2], seasonIDs: [3] }, query: {}, body: {}, method: 'GET', path: '/7' };
  try {
    let next = false;
    const ok = response(); await studentSiteScope(base, ok, () => { next = true; });
    assert.equal(next, true); assert.equal(base.scopedStudent.ID, 7);
    const notFound = response(); await studentSiteScope({ ...base, path: '/8' }, notFound, () => assert.fail());
    assert.equal(notFound.statusCode, 404);
    const wrongSeason = response(); await studentSiteScope({ ...base, path: '/', query: { seasonID: '4' } }, wrongSeason, () => assert.fail());
    assert.equal(wrongSeason.statusCode, 403);
    const inactive = response(); await studentSiteScope({ ...base, path: '/', method: 'POST', body: { seasonID: 3 }, siteScope: { ...base.siteScope, selectedSiteID: 1 } }, inactive, () => assert.fail());
    assert.equal(inactive.statusCode, 400);
  } finally { AppDataSource.getRepository = original; }
});
