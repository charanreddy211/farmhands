const assert = require('node:assert/strict');
const { Client } = require('pg');

const apiBase = (process.env.FARMHANDS_API_URL || 'http://localhost:3000/api').replace(/\/$/, '');
const runId = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
const userIds = [];
const tokens = new Map();
const requestIds = [];

function farmDate(offset = 0) {
  const date = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()));
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function phoneFor(index) {
  const suffix = String(Date.now()).slice(-7);
  return `9${suffix}${String(index).padStart(2, '0')}`;
}

async function queryDatabase(text, parameters = []) {
  const client = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'farmhands',
    password: process.env.DB_PASSWORD || 'farmhands',
    database: process.env.DB_DATABASE || 'farmhands',
  });
  await client.connect();
  try {
    return (await client.query(text, parameters)).rows;
  } finally {
    await client.end();
  }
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

async function configureLabour(userId, index, availableDate, secondAvailableDate) {
  const availableDates = [availableDate, ...(secondAvailableDate ? [secondAvailableDate] : [])];
  const result = await call(`/users/${userId}`, {
    method: 'PATCH',
    token: tokens.get(userId),
    body: {
      roles: ['labour'],
      firstName: `Concurrency Worker ${index}`,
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
      // These are future availability dates. The API intentionally rejects
      // turning on same-day availability after 07:00 India time, so keep the
      // current-day toggle off while still advertising the scheduled date.
      labourAvailable: false,
      labourAvailableDates: availableDates,
      labourAvailablePeopleByDate: Object.fromEntries(availableDates.map((date) => [date, 1])),
    },
  });
  assert.equal(result.status, 200, JSON.stringify(result.data));
}

async function configureFarmer(userId) {
  const result = await call(`/users/${userId}`, {
    method: 'PATCH',
    token: tokens.get(userId),
    body: {
      roles: ['farmer'],
      firstName: 'Concurrency Farmer',
      lastName: 'Test',
      onboardingComplete: true,
      homeAddress: 'Test farm, Akloor',
      homeLatitude: 17.45,
      homeLongitude: 78.38,
      farms: [{
        id: `concurrency-farm-${runId}`,
        name: 'Concurrency Farm',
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

async function createRequest(farmerId, workerIds, date, title, idempotencyKey) {
  const result = await call('/requests', {
    method: 'POST',
    token: tokens.get(farmerId),
    headers: { 'Idempotency-Key': idempotencyKey },
    body: {
      serviceType: 'labour',
      title,
      workType: 'Seed sowing',
      crop: 'Paddy',
      farmLocationId: `concurrency-farm-${runId}`,
      area: 'Akloor test farm',
      startDate: date,
      endDate: date,
      peopleNeeded: 1,
      payPerDay: 500,
      farmerId,
      workerIds,
    },
  });
  return result;
}

async function cleanup() {
  const client = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'farmhands',
    password: process.env.DB_PASSWORD || 'farmhands',
    database: process.env.DB_DATABASE || 'farmhands',
  });
  await client.connect();
  try {
    await client.query('BEGIN');
    if (requestIds.length) {
      await client.query('DELETE FROM "labour_requests" WHERE "id" = ANY($1::uuid[])', [requestIds]);
    }
    if (userIds.length) {
      await client.query('DELETE FROM "users" WHERE "id" = ANY($1::uuid[])', [userIds]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

async function run() {
  const date = farmDate(2);
  const replayDate = farmDate(3);
  const farmerId = await login(phoneFor(1));
  await configureFarmer(farmerId);
  const workerIds = [];

  for (let index = 1; index <= 15; index += 1) {
    const workerId = await login(phoneFor(index + 1));
    await configureLabour(workerId, index, date, replayDate);
    workerIds.push(workerId);
  }

  const raceRequest = await createRequest(
    farmerId,
    workerIds,
    date,
    `15-worker race ${runId}`,
    `race-create-${runId}`,
  );
  assert.equal(raceRequest.status, 201, JSON.stringify(raceRequest.data));
  requestIds.push(raceRequest.data.id);

  const raceResponses = await Promise.all(workerIds.map((workerId, index) => call(
    `/requests/${raceRequest.data.id}/respond`,
    {
      method: 'POST',
      token: tokens.get(workerId),
      headers: { 'Idempotency-Key': `race-accept-${runId}-${index}` },
      body: { workerId, status: 'accepted' },
    },
  )));

  const successfulAccepts = raceResponses.filter((response) => response.status === 201);
  const rejectedAccepts = raceResponses.filter((response) => [400, 409].includes(response.status));
  assert.equal(successfulAccepts.length, 1, `Expected one successful accept, got ${JSON.stringify(raceResponses.map((item) => item.status))}`);
  assert.equal(rejectedAccepts.length, 14, `Expected fourteen rejected accepts, got ${JSON.stringify(raceResponses.map((item) => item.status))}`);

  const bookingRows = await queryDatabase(
    'SELECT COUNT(*)::int AS count FROM "bookings" WHERE "requestId" = $1 AND "status" = \'confirmed\'',
    [raceRequest.data.id],
  );
  assert.equal(bookingRows[0].count, 1, 'The race must create exactly one confirmed booking.');
  console.log(`PASS 15-worker double-booking race: one 201, fourteen ${raceResponses.filter((item) => item.status !== 201).map((item) => item.status).join('/')}, one booking.`);

  const duplicateTitle = `idempotency duplicate tap ${runId}`;
  const duplicateKey = `duplicate-create-${runId}`;
  const duplicateBody = {
    serviceType: 'labour',
    title: duplicateTitle,
    workType: 'Seed sowing',
    crop: 'Paddy',
    farmLocationId: `concurrency-farm-${runId}`,
    area: 'Akloor test farm',
    startDate: replayDate,
    endDate: replayDate,
    peopleNeeded: 1,
    payPerDay: 500,
    farmerId,
    workerIds: [workerIds[0]],
  };

  const duplicateResponses = await Promise.all(Array.from({ length: 5 }, () => call('/requests', {
    method: 'POST',
    token: tokens.get(farmerId),
    headers: { 'Idempotency-Key': duplicateKey },
    body: duplicateBody,
  })));
  const duplicateSuccesses = duplicateResponses.filter((response) => response.status === 201);
  const duplicateConflicts = duplicateResponses.filter((response) => response.status === 409);
  assert.ok(duplicateSuccesses.length >= 1, `Expected at least one successful idempotent create: ${JSON.stringify(duplicateResponses)}`);
  assert.equal(duplicateSuccesses.length + duplicateConflicts.length, 5, `Unexpected duplicate statuses: ${JSON.stringify(duplicateResponses.map((item) => item.status))}`);
  const duplicateRequestId = duplicateSuccesses[0].data.id;
  assert.ok(duplicateSuccesses.every((response) => response.data.id === duplicateRequestId), 'Successful duplicate responses must replay the same request ID.');
  if (!requestIds.includes(duplicateRequestId)) requestIds.push(duplicateRequestId);

  const replay = await call('/requests', {
    method: 'POST',
    token: tokens.get(farmerId),
    headers: { 'Idempotency-Key': duplicateKey },
    body: duplicateBody,
  });
  assert.equal(replay.status, 201, JSON.stringify(replay.data));
  assert.equal(replay.data.id, duplicateRequestId, 'A retry after processing must replay the original result.');

  const duplicateRows = await queryDatabase(
    'SELECT COUNT(*)::int AS count FROM "labour_requests" WHERE "title" = $1',
    [duplicateTitle],
  );
  assert.equal(duplicateRows[0].count, 1, 'Five duplicate taps must create one database request.');
  console.log(`PASS 5-tap idempotency: statuses ${duplicateResponses.map((item) => item.status).join(', ')}, replay 201, one database row.`);
}

run()
  .catch((error) => {
    console.error(`Concurrency edge test failed: ${error.stack || error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await cleanup();
      console.log('Temporary concurrency accounts and records cleaned up.');
    } catch (error) {
      console.error(`Concurrency cleanup failed: ${error.stack || error.message}`);
      process.exitCode = 1;
    }
  });
