'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSiteIDs, replaceSeasonSites } = require('../src/services/siteAssignmentService');
const Site = require('../src/entities/Site');
const SeasonSite = require('../src/entities/SeasonSite');

test('site assignment validates and deduplicates IDs', () => {
  assert.deepEqual(normalizeSiteIDs(['1', 2, 1]), [1, 2]);
  for (const input of [[], null, [0], ['x']]) assert.throws(() => normalizeSiteIDs(input));
});

test('season sites cannot be disabled while data belongs to them', async () => {
  let deleted = false;
  const manager = { getRepository(schema) {
    if (schema === Site) return { findBy: async () => [{ ID: 1 }] };
    if (schema === SeasonSite) return { find: async () => [{ siteID: 1 }, { siteID: 2 }], delete: async () => { deleted = true; }, save: async () => {} };
    return { count: async () => 1 };
  } };
  await assert.rejects(replaceSeasonSites(manager, 3, [1]), /No se puede desactivar/);
  assert.equal(deleted, false);
});
