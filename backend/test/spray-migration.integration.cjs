// Run only against the disposable local spray test database. All DDL is rolled back.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { Client } = require('pg');
require('ts-node/register');
const { CreateSprayDomain1800001200000 } = require('../src/spray/migrations/1800001200000-CreateSprayDomain');
const { AddSprayRequestLifecycle1800001300000 } = require('../src/spray/migrations/1800001300000-AddSprayRequestLifecycle');

if (process.env.SPRAY_TEST_ALLOW_WRITES !== '1' || !/^farmhands_spray_test_\d+$/.test(process.env.DB_DATABASE || '')) {
  throw new Error('Use a disposable local spray test database and explicitly enable writes.');
}

async function main() {
  const client = new Client({ host: '127.0.0.1', port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'farmhands', password: process.env.DB_PASSWORD || 'farmhands',
    database: process.env.DB_DATABASE });
  await client.connect();
  const schema = 'spray_check_' + randomBytes(6).toString('hex');
  try {
    await client.query('BEGIN');
    await client.query(`CREATE SCHEMA "${schema}"`);
    await client.query(`SET LOCAL search_path TO "${schema}", public`);
    await client.query('CREATE TABLE users (id uuid PRIMARY KEY)');
    const runner = { query: (sql) => client.query(sql) };
    const migrations = [new CreateSprayDomain1800001200000(), new AddSprayRequestLifecycle1800001300000()];
    for (const migration of migrations) await migration.up(runner);
    const columns = await client.query('SELECT column_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2', [schema, 'spray_bookings']);
    assert.ok(columns.rows.some((row) => row.column_name === 'expiresAt'));
    assert.ok(columns.rows.some((row) => row.column_name === 'respondedAt'));
    const indexes = await client.query('SELECT indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname = $2', [schema, 'UQ_spray_booking_active_slot']);
    assert.match(indexes.rows[0].indexdef, /pending/);
    for (const migration of [...migrations].reverse()) await migration.down(runner);
    const tables = await client.query('SELECT tablename FROM pg_tables WHERE schemaname = $1', [schema]);
    assert.deepEqual(tables.rows.map((row) => row.tablename), ['users']);
    console.log('Spray migrations up/down passed; all changes rolled back.');
  } finally {
    await client.query('ROLLBACK');
    await client.end();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
