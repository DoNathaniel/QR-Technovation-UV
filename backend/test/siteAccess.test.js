'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { visibleSiteCodes } = require('../src/utils/siteAccess');
const central = { ID: 3, code: 'casa_central' };
const sanFelipe = { ID: 8, code: 'san_felipe' };

test('site visibility follows the selected assigned site', () => {
  assert.deepEqual(visibleSiteCodes([central], 3), ['casa_central', 'san_felipe']);
  assert.deepEqual(visibleSiteCodes([sanFelipe], 8), ['san_felipe']);
  assert.deepEqual(visibleSiteCodes([sanFelipe], 3), []);
  assert.deepEqual(visibleSiteCodes([central, sanFelipe], 8), ['san_felipe']);
  assert.deepEqual(visibleSiteCodes([central, sanFelipe], 3), ['casa_central', 'san_felipe']);
  assert.deepEqual(visibleSiteCodes([], 3), []);
});
