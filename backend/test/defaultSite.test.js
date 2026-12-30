'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Site = require('../src/entities/Site');
const SeasonSite = require('../src/entities/SeasonSite');
const { defaultSiteForSeason } = require('../src/utils/defaultSite');

function manager({ exists = true, active = true } = {}) {
  return { getRepository(schema) {
    if (schema === Site) return { findOne: async () => exists ? { ID: 4 } : null };
    if (schema === SeasonSite) return { findOne: async ({ where }) => active && where.seasonID === 3 && where.siteID === 4 ? where : null };
    throw new Error('Unexpected repository');
  } };
}

test('default site must exist and be active when creating season-bound data', async () => {
  assert.equal(await defaultSiteForSeason(manager(), 3), 4);
  assert.equal(await defaultSiteForSeason(manager()), 4);
  await assert.rejects(defaultSiteForSeason(manager({ active: false }), 3), /no está activa/);
  await assert.rejects(defaultSiteForSeason(manager({ exists: false }), 3), /no está configurada/);
});
