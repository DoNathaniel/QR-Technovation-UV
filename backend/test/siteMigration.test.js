'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { migrate } = require('../scripts/migrate-sites');
const { AppDataSource } = require('../src/database/data-source');

function fakeConnection({ completed = false, locked = false } = {}) {
  const calls = [];
  return {
    calls,
    async query(sql) {
      calls.push(sql);
      if (sql.includes('GET_LOCK')) return [[{ acquired: locked ? 0 : 1 }]];
      return [[]];
    },
    async execute(sql, params) {
      calls.push([sql, params]);
      if (sql.startsWith('SELECT name FROM app_migrations')) return [completed ? [{ name: 'sites_v1' }] : []];
      if (sql.startsWith('SELECT ID FROM sites')) return [[{ ID: 7 }]];
      if (sql.includes('information_schema.')) return [[]];
      return [[]];
    },
  };
}

test('migration assigns existing records to the actual Casa Central ID and marks completion last', async () => {
  const connection = fakeConnection();
  assert.deepEqual(await migrate(connection), { alreadyApplied: false });
  const updates = connection.calls.filter(call => Array.isArray(call) && call[0].startsWith('UPDATE `'));
  assert.equal(updates.length, 3);
  assert.ok(updates.every(([, params]) => params[0] === 7));
  const marker = connection.calls.findIndex(call => Array.isArray(call) && call[0].startsWith('INSERT INTO app_migrations'));
  assert.equal(marker, connection.calls.length - 2);
});

test('completed migration does not reassign records and lock contention fails closed', async () => {
  const connection = fakeConnection({ completed: true });
  assert.deepEqual(await migrate(connection), { alreadyApplied: true });
  assert.ok(!connection.calls.some(call => Array.isArray(call) && call[0].startsWith('UPDATE `')));
  await assert.rejects(migrate(fakeConnection({ locked: true })), /Otra migración/);
});

test('site entities and their foreign keys build valid TypeORM metadata', async () => {
  await AppDataSource.buildMetadatas();
  for (const table of ['teams', 'students', 'guardians']) {
    const entity = AppDataSource.entityMetadatas.find(item => item.tableName === table);
    assert.ok(entity.columns.some(column => column.databaseName === 'siteID'));
    assert.ok(entity.foreignKeys.some(key => key.name === `FK_${table}_site`));
  }
});
