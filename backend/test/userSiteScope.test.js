'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { AppDataSource } = require('../src/database/data-source');
const User = require('../src/entities/User');
const UserSite = require('../src/entities/UserSite');
const { userSiteScope } = require('../src/middleware/userSiteScope');
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test('user updates cannot target people or seasons outside the selected site', async () => {
  const original = AppDataSource.getRepository;
  let targetSites = [2];
  AppDataSource.getRepository = schema => {
    if (schema === User) return { findOne: async () => ({ ID: 7, rol: 'voluntario', temporadas: [3] }) };
    if (schema === UserSite) return { find: async () => targetSites.map(siteID => ({ siteID })) };
    throw new Error('Unexpected repository');
  };
  const req = { path: '/7', method: 'PUT', query: {}, body: { temporadas: [3] }, user: { rol: 'admin' }, siteScope: { visibleSiteIDs: [2], seasonIDs: [3] } };
  try {
    let passed = false; await userSiteScope(req, response(), () => { passed = true; }); assert.equal(passed, true);
    targetSites = [1, 2]; const shared = response(); await userSiteScope(req, shared, () => assert.fail()); assert.equal(shared.statusCode, 403);
    targetSites = [1]; const other = response(); await userSiteScope(req, other, () => assert.fail()); assert.equal(other.statusCode, 404);
    const season = response(); await userSiteScope({ ...req, path: '/', body: { temporadas: [4] } }, season, () => assert.fail()); assert.equal(season.statusCode, 403);
  } finally { AppDataSource.getRepository = original; }
});
