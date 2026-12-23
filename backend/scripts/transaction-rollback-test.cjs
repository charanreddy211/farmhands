const assert = require('node:assert/strict');
const { Client } = require('pg');

const apiBase = (process.env.FARMHANDS_API_URL || 'http://localhost:3000/api').replace(/\/$/, '');
const runId = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
const userIds = [];
const tokens = new Map();
const requestTitle = `rollback test ${runId}`;
const idempotencyKey = `rollback-${runId}`;
const farmId = `rollback-farm-${runId}`;

function dbConfig() {
  return {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'farmhands',
    password: process.env.DB_PASSWORD || 'farmhands',
    database: process.env.DB_DATABASE || 'farmhands',
  };
}

function farmDate(offset = 0) {
  const date = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()));
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function phoneFor(index) {
  const suffix = String(Date.now()).slice(-7);
  return `9${suffix}${String(index).padStart(2, '0')}`;
}

async function call(route, { method = 'GET', body, token, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (token) requestHeaders.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${apiBase}${route}`, { method, headers: requestHeaders, body: payload });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data };
}

async function withDatabase(work) {
  const client = new Client(dbConfig());
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

async function login(phone) {
  const requested = await call('/auth/request-otp', { method: 'POST', body: { phone } });
  assert.equal(requested.status, 201, JSON.stringify(requested.data));
  const verified = await call('/auth/verify-otp', {
    method: 'POST',
    body: { phone, otp: 'test-code' },
  });
  assert.equal(verified.status, 201, JSON.stringify(verified.data));
  const userId = verified.data.user.id;
  userIds.push(userId);
  tokens.set(userId, verified.data.token);
  return userId;
}

async function configureFarmer(userId) {
  const result = await call(`/users/${userId}`, {
    method: 'PATCH',
    token: tokens.get(userId),
    body: {
      roles: ['farmer'],
      firstName: 'Rollback Farmer',
      lastName: 'Test',
      onboardingComplete: true,
      homeAddress: 'Test farm, Akloor',
      homeLatitude: 17.45,
      homeLongitude: 78.38,
      farms: [{
        id: farmId,
        name: 'Rollback Farm',
        acres: 2,
        crop: 'Paddy',
        address: 'Akloor test farm',
        mapLink: null,
        latitude: 17.45,
        longitude: 78.38,
      }],
    },
  });
  assert.equal(result.status, 200, JSON.stringify(result.data));
}

async function configureLabour(userId, date) {
  const result = await call(`/users/${userId}`, {
    method: 'PATCH',
    token: tokens.get(userId),
    body: {
      roles: ['labour'],
      firstName: 'Rollback Worker',
      lastName: 'Test',
      onboardingComplete: true,
      homeAddress: 'Test farm, Akloor',
      homeLatitude: 17.45,
      homeLongitude: 78.38,
      labourSkills: ['Seed sowing'],
      labourArea: 'Akloor',
      labourDailyRate: 500,
      labourTravelRadius: 20,
      labourLatitude: 17.45,
      labourLongitude: 78.38,
      labourAvailable: false,
      labourAvailableDates: [date],
      labourAvailablePeopleByDate: { [date]: 1 },
    },
  });
  assert.equal(result.status, 200, JSON.stringify(result.data));
}

async function installFailureTrigger(client) {
  await client.query(`
    CREATE OR REPLACE FUNCTION farmhands_test_fail_recipient_insert()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
    BEGIN
      RAISE EXCEPTION 'intentional rollback test failure';
    END;
    $$;
  `);
  await client.query('DROP TRIGGER IF EXISTS farmhands_test_fail_recipient_insert ON "request_recipients"');
  await client.query(`
    CREATE TRIGGER farmhands_test_fail_recipient_insert
    AFTER INSERT ON "request_recipients"
    FOR EACH ROW EXECUTE FUNCTION farmhands_test_fail_recipient_insert();
  `);
}

async function removeFailureTrigger(client) {
  await client.query('DROP TRIGGER IF EXISTS farmhands_test_fail_recipient_insert ON "request_recipients"');
  await client.query('DROP FUNCTION IF EXISTS farmhands_test_fail_recipient_insert()');
}

async function cleanup() {
  await withDatabase(async (client) => {
    await removeFailureTrigger(client);
    await client.query('BEGIN');
    try {
      await client.query('DELETE FROM "labour_requests" WHERE "title" = $1', [requestTitle]);
      if (userIds.length) {
        await client.query('DELETE FROM "idempotency_keys" WHERE "userId" = ANY($1::uuid[])', [userIds]);
        await client.query('DELETE FROM "worker_reviews" WHERE "farmerId" = ANY($1::uuid[]) OR "workerId" = ANY($1::uuid[])', [userIds]);
        await client.query('DELETE FROM "saved_workers" WHERE "farmerId" = ANY($1::uuid[]) OR "workerId" = ANY($1::uuid[])', [userIds]);
        await client.query('DELETE FROM "worker_search_alerts" WHERE "farmerId" = ANY($1::uuid[])', [userIds]);
        await client.query('DELETE FROM "labour_groups" WHERE "leaderId" = ANY($1::uuid[])', [userIds]);
        await client.query('DELETE FROM "users" WHERE "id" = ANY($1::uuid[])', [userIds]);
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
}

async function run() {
  const date = farmDate(2);
  const farmerId = await login(phoneFor(1));
  const workerId = await login(phoneFor(2));
  await configureFarmer(farmerId);
  await configureLabour(workerId, date);

  await withDatabase(installFailureTrigger);
  const response = await call('/requests', {
    method: 'POST',
    token: tokens.get(farmerId),
    headers: { 'Idempotency-Key': idempotencyKey },
    body: {
      serviceType: 'labour',
      title: requestTitle,
      workType: 'Seed sowing',
      crop: 'Paddy',
      farmLocationId: farmId,
      area: 'Akloor test farm',
      startDate: date,
      endDate: date,
      peopleNeeded: 1,
      payPerDay: 500,
      farmerId,
      workerIds: [workerId],
    },
  });

  assert.equal(response.status, 500, `Expected the injected failure to return 500, got ${response.status}: ${JSON.stringify(response.data)}`);
  const persistedRows = await withDatabase((client) => client.query(`
    SELECT r.id, rr."workerId"
    FROM "labour_requests" r
    LEFT JOIN "request_recipients" rr ON rr."requestId" = r.id
    WHERE r."title" = $1
  `, [requestTitle]).then((result) => result.rows));
  assert.equal(persistedRows.length, 0, `Rollback left partial request rows: ${JSON.stringify(persistedRows)}`);

  const idempotencyRows = await withDatabase((client) => client.query(`
    SELECT id FROM "idempotency_keys"
    WHERE "userId" = $1 AND "scope" = 'request.create' AND "key" = $2
  `, [farmerId, idempotencyKey]).then((result) => result.rows));
  assert.equal(idempotencyRows.length, 0, 'A failed mutation must release its idempotency claim for a safe retry.');

  console.log('PASS transaction rollback: injected recipient failure left zero request/recipient rows.');
  console.log('PASS failed mutation cleanup: idempotency claim was released.');
}

run()
  .catch((error) => {
    console.error(`Transaction rollback test failed: ${error.stack || error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await cleanup();
      console.log('Temporary rollback accounts and records cleaned up.');
    } catch (error) {
      console.error(`Rollback cleanup failed: ${error.stack || error.message}`);
      process.exitCode = 1;
    }
  });
