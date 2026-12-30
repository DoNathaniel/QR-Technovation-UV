'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { visibleSiteCodes } = require('../src/utils/siteAccess');
const central = { ID: 3, code: 'casa_central' };
const sanFelipe = { ID: 8, code: 'san_felipe' };

test('cross-site visibility requires both assignments and an administrative role', () => {
  assert.deepEqual(visibleSiteCodes([central], 3, 'voluntario'), ['casa_central']);
  assert.deepEqual(visibleSiteCodes([central, sanFelipe], 3, 'voluntario'), ['casa_central']);
  assert.deepEqual(visibleSiteCodes([central, sanFelipe], 8, 'voluntario'), ['san_felipe']);
  assert.deepEqual(visibleSiteCodes([central], 3, 'admin'), ['casa_central']);
  assert.deepEqual(visibleSiteCodes([sanFelipe], 8, 'admin'), ['san_felipe']);
  assert.deepEqual(visibleSiteCodes([sanFelipe], 3, 'admin'), []);
  assert.deepEqual(visibleSiteCodes([central, sanFelipe], 8, 'admin'), ['san_felipe']);
  assert.deepEqual(visibleSiteCodes([central, sanFelipe], 3, 'admin'), ['casa_central', 'san_felipe']);
  assert.deepEqual(visibleSiteCodes([central, sanFelipe], 3, 'superadmin'), ['casa_central', 'san_felipe']);
  assert.deepEqual(visibleSiteCodes([], 3, 'admin'), []);
});
