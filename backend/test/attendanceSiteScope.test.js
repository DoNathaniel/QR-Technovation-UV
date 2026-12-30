'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { AppDataSource } = require('../src/database/data-source');
const Student = require('../src/entities/Student');
const { attendanceSiteScope } = require('../src/middleware/attendanceSiteScope');
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test('attendance requests validate student and season before reading or writing', async () => {
  const original = AppDataSource.getRepository;
  AppDataSource.getRepository = schema => {
    if (schema === Student) return { findOne: async ({ where }) => where.ID === 7 ? { ID: 7, seasonID: 3, siteID: 2 } : null };
    throw new Error('Unexpected repository');
  };
  const base = { siteScope: { selectedSiteID: 2, visibleSiteIDs: [2], seasonIDs: [3] }, query: {}, body: {}, path: '/student/7' };
  try {
    let passed = false;
    await attendanceSiteScope(base, response(), () => { passed = true; }); assert.equal(passed, true);
    const missing = response(); await attendanceSiteScope({ ...base, path: '/student/8' }, missing, () => assert.fail()); assert.equal(missing.statusCode, 404);
    const otherSeason = response(); await attendanceSiteScope({ ...base, path: '/season/4' }, otherSeason, () => assert.fail()); assert.equal(otherSeason.statusCode, 403);
    const malformed = response(); await attendanceSiteScope({ ...base, path: '/season/3abc' }, malformed, () => assert.fail()); assert.equal(malformed.statusCode, 400);
    const forged = response(); await attendanceSiteScope({ ...base, path: '/', body: { studentID: 7 }, query: { seasonID: 4 } }, forged, () => assert.fail()); assert.equal(forged.statusCode, 403);
  } finally { AppDataSource.getRepository = original; }
});
