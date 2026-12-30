'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { AppDataSource } = require('../src/database/data-source');
const User = require('../src/entities/User');
const UserSite = require('../src/entities/UserSite');
const Site = require('../src/entities/Site');
const controller = require('../src/controllers/userController');

test('an administrator cannot assign a site they lack or modify a superadmin', async () => {
  const original = AppDataSource.getRepository;
  let targetRole = 'voluntario';
  AppDataSource.getRepository = schema => {
    if (schema === User) return { findOne: async () => ({ ID: 9, rol: targetRole }) };
    if (schema === Site) return { find: async () => [{ ID: 1, code: 'casa_central' }, { ID: 2, code: 'san_felipe' }] };
    if (schema === UserSite) return { find: async options => options.where.userID === 2
      ? [{ siteID: 2, site: { ID: 2, code: 'san_felipe' } }] : [{ siteID: 2 }] };
    throw new Error('Unexpected repository');
  };
  const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
  try {
    const req = { params: { id: '9' }, user: { id: 2, rol: 'admin' }, siteScope: { visibleSiteIDs: [2] }, body: { siteIDs: [1] } };
    const denied = response(); await controller.setUserSites(req, denied);
    assert.equal(denied.statusCode, 403);
    targetRole = 'superadmin';
    const superadmin = response(); await controller.setUserSites(req, superadmin);
    assert.equal(superadmin.statusCode, 403);
  } finally { AppDataSource.getRepository = original; }
});
