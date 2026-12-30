'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const attendance = require('../src/routes/attendance');
const dates = require('../src/routes/seasonDates');

function response() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } };
}

test('all attendance routes require authentication before reaching handlers', () => {
  const layer = attendance.stack[0];
  assert.equal(layer.name, 'authenticateToken');
  const res = response();
  let nextCalled = false;
  layer.handle({ headers: {} }, res, () => { nextCalled = true; });
  assert.equal(res.statusCode, 401);
  assert.equal(nextCalled, false);
});

test('deleting a season date requires authentication and superadmin role', () => {
  const layer = dates.stack.find(item => item.route?.path === '/:seasonID/dates/:id' && item.route.methods.delete);
  assert.ok(layer);
  const [authenticate, authorize] = layer.route.stack;
  const unauthenticated = response();
  authenticate.handle({ headers: {} }, unauthenticated, () => assert.fail('Unauthenticated request continued'));
  assert.equal(unauthenticated.statusCode, 401);
  const forbidden = response();
  authorize.handle({ user: { rol: 'admin' } }, forbidden, () => assert.fail('Admin request continued'));
  assert.equal(forbidden.statusCode, 403);
});
