'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { installSocketAccess, emitAttendance, disconnectSiteSessions } = require('../src/utils/socketAccess');
const User = require('../src/entities/User');
const UserSite = require('../src/entities/UserSite');
const SeasonSite = require('../src/entities/SeasonSite');

test('socket authentication and room membership enforce season and selected site', async () => {
  let auth, connection, joined = [];
  const io = { use(fn) { auth = fn; }, on(name, fn) { if (name === 'connection') connection = fn; } };
  const sites = [{ ID: 1, code: 'casa_central' }, { ID: 2, code: 'san_felipe' }];
  let assigned = [sites[1]];
  let role = 'admin';
  const ds = { getRepository(schema) {
    if (schema === User) return { findOne: async () => ({ ID: 5, rol: role, temporadas: [3] }) };
    if (schema === UserSite) return { find: async () => assigned.map(site => ({ site })) };
    if (schema === SeasonSite) return { find: async () => sites.map(site => ({ siteID: site.ID, site })) };
    throw new Error('Unexpected repository');
  } };
  installSocketAccess(io, ds);
  const handlers = {};
  const socket = { data: {}, rooms: new Set(['socket-id']), handshake: { auth: {} }, on(name, fn) { handlers[name] = fn; }, async join(room) { joined.push(room); }, async leave() {} };
  auth(socket, error => assert.ok(error));
  socket.handshake.auth.token = jwt.sign({ id: 5 }, process.env.JWT_SECRET || 'secret_key');
  auth(socket, error => assert.equal(error, undefined));
  connection(socket);
  let result;
  await handlers['join-season']({ seasonID: 3, siteID: 1 }, value => { result = value; });
  assert.equal(result.ok, false);
  await handlers['join-season']({ seasonID: 3, siteID: 2 }, value => { result = value; });
  assert.deepEqual(joined, ['season:3:site:2']);
  assigned = sites; joined = [];
  await handlers['join-season']({ seasonID: 3, siteID: 1 }, value => { result = value; });
  assert.deepEqual(joined, ['season:3:site:1', 'season:3:site:2']);
  role = 'voluntario'; joined = [];
  await handlers['join-season']({ seasonID: 3, siteID: 1 }, value => { result = value; });
  assert.deepEqual(joined, ['season:3:site:1']);
  assigned = [sites[0]]; role = 'admin'; joined = [];
  await handlers['join-season']({ seasonID: 3, siteID: 1 }, value => { result = value; });
  assert.deepEqual(joined, ['season:3:site:1']);
  joined = [];
  await handlers['join-season']({ seasonID: 4, siteID: 1 }, value => { result = value; });
  assert.equal(result.ok, false);
  assert.deepEqual(joined, []);
});

test('attendance events go only to the student site room', () => {
  let actual;
  const io = { to(room) { return { emit(event, payload) { actual = { room, event, payload }; } }; } };
  emitAttendance(io, { seasonID: 3, siteID: 2 }, { ID: 9 });
  assert.deepEqual(actual, { room: 'season:3:site:2', event: 'attendance-registered', payload: { ID: 9 } });
});

test('changing an assignment disconnects only that user’s active sockets', async () => {
  const disconnected = [];
  const io = { fetchSockets: async () => [1, 2, 1].map(id => ({ data: { userID: id }, disconnect: () => disconnected.push(id) })) };
  await disconnectSiteSessions(io, 1);
  assert.deepEqual(disconnected, [1, 1]);
});
