'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { AppDataSource } = require('../src/database/data-source');
const Team = require('../src/entities/Team');
const Student = require('../src/entities/Student');
const UserSite = require('../src/entities/UserSite');
const { teamSiteScope } = require('../src/middleware/teamSiteScope');
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test('team assignments must stay within the authorized season and site', async () => {
  const original = AppDataSource.getRepository;
  AppDataSource.getRepository = schema => {
    if (schema === Team) return { findOne: async ({ where }) => where.ID === 4 ? { ID: 4, siteID: 2, seasonID: 3 } : null };
    if (schema === Student) return { findOne: async ({ where }) => where.ID === 7 ? { ID: 7, siteID: 2, seasonID: 3 } : { ID: 8, siteID: 1, seasonID: 3 } };
    if (schema === UserSite) return { findOne: async ({ where }) => where.userID === 9 && where.siteID === 2 ? where : null };
    throw new Error('Unexpected repository');
  };
  const base = { siteScope: { selectedSiteID: 2, visibleSiteIDs: [2], seasonIDs: [3] }, query: {}, method: 'POST', path: '/assign-student', body: { teamID: 4, studentID: 7, seasonID: 3 } };
  try {
    let passed = false;
    await teamSiteScope(base, response(), () => { passed = true; });
    assert.equal(passed, true);
    const crossSite = response(); await teamSiteScope({ ...base, body: { ...base.body, studentID: 8 } }, crossSite, () => assert.fail());
    assert.equal(crossSite.statusCode, 404);
    const wrongMentor = response(); await teamSiteScope({ ...base, path: '/assign-mentor', body: { teamID: 4, mentorID: 10, seasonID: 3 } }, wrongMentor, () => assert.fail());
    assert.equal(wrongMentor.statusCode, 400);
    const missingTeam = response(); await teamSiteScope({ ...base, path: '/remove-mentor', body: { mentorID: 9, seasonID: 3 } }, missingTeam, () => assert.fail());
    assert.equal(missingTeam.statusCode, 400);
  } finally { AppDataSource.getRepository = original; }
});
