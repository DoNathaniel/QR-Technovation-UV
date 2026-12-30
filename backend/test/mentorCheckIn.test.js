'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readGeofence, validatePosition } = require('../src/utils/mentorCheckIn');
const fence = { latitude: -33, longitude: -71, radius: 150, maxAccuracy: 50 };
const now = Date.now();
const position = { latitude: -33, longitude: -71, accuracy: 10, timestamp: now };
test('geofence fails closed for missing or invalid configuration', () => {
  assert.equal(readGeofence({}), null);
  assert.equal(readGeofence({ MENTOR_CHECKIN_LATITUDE: ' ', MENTOR_CHECKIN_LONGITUDE: '-71', MENTOR_CHECKIN_RADIUS_METERS: '150', MENTOR_CHECKIN_MAX_ACCURACY_METERS: '50' }), null);
  assert.equal(validatePosition(position, null).ok, false);
});
test('reads a separately configured San Felipe geofence without falling back to Casa Central', () => {
  const env = {
    MENTOR_CHECKIN_LATITUDE: '-33', MENTOR_CHECKIN_LONGITUDE: '-71',
    MENTOR_CHECKIN_RADIUS_METERS: '150', MENTOR_CHECKIN_MAX_ACCURACY_METERS: '50',
    MENTOR_CHECKIN_SAN_FELIPE_LATITUDE: '-32.75', MENTOR_CHECKIN_SAN_FELIPE_LONGITUDE: '-70.72',
    MENTOR_CHECKIN_SAN_FELIPE_RADIUS_METERS: '100', MENTOR_CHECKIN_SAN_FELIPE_MAX_ACCURACY_METERS: '30',
  };
  assert.deepEqual(readGeofence(env, 'MENTOR_CHECKIN_SAN_FELIPE'), { latitude: -32.75, longitude: -70.72, radius: 100, maxAccuracy: 30 });
  delete env.MENTOR_CHECKIN_SAN_FELIPE_LATITUDE;
  assert.equal(readGeofence(env, 'MENTOR_CHECKIN_SAN_FELIPE'), null);
  assert.equal(readGeofence(env).latitude, -33);
});
test('accepts fresh precise location at campus and rejects far locations', () => {
  assert.equal(validatePosition(position, fence, now).ok, true);
  assert.equal(validatePosition({ ...position, latitude: -34 }, fence, now).ok, false);
});
test('rejects imprecise, stale, future and malformed positions', () => {
  for (const changes of [{ accuracy: 500 }, { accuracy: -1 }, { timestamp: now - 61000 }, { timestamp: now + 11000 }, { latitude: ' -33' }, { longitude: 181 }, { latitude: NaN }]) {
    assert.equal(validatePosition({ ...position, ...changes }, fence, now).ok, false);
  }
});
test('uncertainty must fit entirely inside radius', () => {
  assert.equal(validatePosition({ ...position, latitude: -33 + 140 / 111195, accuracy: 20 }, fence, now).ok, false);
});
