// Run against the local development API and its local PostgreSQL database only.
const assert = require('node:assert/strict');
const { randomInt, randomUUID } = require('node:crypto');
const { Client } = require('pg');

const base = process.env.FARMHANDS_API_URL || 'http://127.0.0.1:3000/api';
const host = process.env.DB_HOST || '127.0.0.1';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(base).hostname), 'Local API required');
assert.ok(['127.0.0.1', 'localhost'].includes(host), 'Local database required');
const db = new Client({
  host, port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USERNAME || 'farmhands',
  password: process.env.DB_PASSWORD || 'farmhands',
  database: process.env.DB_DATABASE || 'farmhands',
});
const runId = randomUUID();
const users = [];
const requests = [];
const location = { address: 'Akloor, Telangana, India', latitude: 17.45, longitude: 78.38 };
const dateKey = (offset) => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const date = new Date(parts + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};
const day = dateKey(2);
const next = dateKey(3);

async function call(path, { token, method = 'GET', body, key } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  return { status: response.status, data };
}
async function account(role, index) {
  let phone;
  do {
    phone = '9' + String(randomInt(100000000, 1000000000));
  } while ((await db.query('SELECT 1 FROM users WHERE phone = $1', [phone])).rowCount);
  const login = await call('/auth/verify-otp', { method: 'POST', body: { phone, otp: 'test-code' } });
  assert.equal(login.status, 201, JSON.stringify(login.data));
  const user = { id: login.data.user.id, token: login.data.token };
  users.push(user);
  // Confirm the API points to this local database before continuing.
  assert.equal((await db.query('SELECT 1 FROM users WHERE id = $1 AND phone = $2', [user.id, phone])).rowCount, 1);
  const profile = await call('/users/' + user.id, {
    method: 'PATCH', token: user.token,
    body: {
      roles: [role], firstName: 'AvailabilityTest', lastName: index + '-' + runId.slice(0, 8),
      onboardingComplete: true, homeAddress: location.address,
      homeLatitude: location.latitude, homeLongitude: location.longitude,
      ...(role === 'labour' ? {
        labourSkills: ['Seed sowing'], labourArea: location.address,
        labourLatitude: location.latitude, labourLongitude: location.longitude,
        labourTravelRadius: 20, labourAvailableDates: [day, next],
        labourAvailablePeopleByDate: { [day]: 1, [next]: 1 }, labourAvailable: false,
      } : {}),
    },
  });
  assert.equal(profile.status, 200, JSON.stringify(profile.data));
  return user;
}
async function search(farmer, date, pageSize) {
  const query = new URLSearchParams({
    from: date, to: date, farmerId: farmer.id, serviceType: 'labour',
    latitude: String(location.latitude), longitude: String(location.longitude), maxDistanceKm: '20',
  });
  if (pageSize) query.set('pageSize', String(pageSize));
  const result = await call('/workers?' + query, { token: farmer.token });
  assert.equal(result.status, 200, JSON.stringify(result.data));
  return result.data;
}
async function request(farmer, workers, count, workDate = day) {
  const result = await call('/requests', {
    method: 'POST', token: farmer.token, key: randomUUID(),
    body: {
      serviceType: 'labour', title: 'AvailabilityTest ' + runId,
      workType: 'Seed sowing', crop: 'Paddy', farmLocation: location,
      area: location.address, startDate: workDate, endDate: workDate,
      peopleNeeded: count, payPerDay: 500, farmerId: farmer.id,
      workerIds: workers.map((worker) => worker.id),
    },
  });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  requests.push(result.data.id);
  return result.data.id;
}
async function accept(id, worker) {
  return call('/requests/' + id + '/respond', {
    method: 'POST', token: worker.token, key: randomUUID(),
    body: { workerId: worker.id, status: 'accepted' },
  });
}
async function run() {
  await db.connect();
  const farmer = await account('farmer', 0);
  const workers = [];
  for (let index = 1; index <= 5; index++) workers.push(await account('labour', index));
  const ids = new Set(workers.map((worker) => worker.id));
  const testIds = (result) => result.workers.filter((worker) => ids.has(worker.id) && worker.available).map((worker) => worker.id);
  assert.equal(testIds(await search(farmer, day)).length, 5, 'All five test workers should initially be free');
  const firstPage = await search(farmer, day, 1);
  assert.equal(firstPage.workers.length, 1);
  assert.equal(firstPage.availablePeopleCount, 5, 'People count must include all pages');
  console.log('PASS five workers available on the selected date');
  const id = await request(farmer, workers, 2);
  const replies = await Promise.all(workers.map((worker) => accept(id, worker)));
  assert.equal(replies.filter((reply) => reply.status === 201).length, 2, 'Only two acceptances may be confirmed');
  assert.equal(replies.filter((reply) => [400, 409].includes(reply.status)).length, 3);
  const after = await search(farmer, day);
  if (testIds(after).length !== 3) {
    console.log('Diagnostic', {
      total: after.total, availableCount: after.availableCount, bookedCount: after.bookedWorkerIds.filter((id) => ids.has(id)).length,
      returned: after.workers.filter((worker) => ids.has(worker.id)).map((worker) => ({ available: worker.available, groupSize: worker.groupSize })),
      recipients: (await db.query('SELECT status, count(*)::int AS count FROM request_recipients WHERE "requestId" = $1 GROUP BY status', [id])).rows,
      request: (await db.query('SELECT status FROM labour_requests WHERE id = $1', [id])).rows,
    });
  }
  assert.equal(testIds(after).length, 3, 'The two booked workers must disappear on that date');
  assert.ok(after.bookedWorkerIds.filter((workerId) => ids.has(workerId)).length === 2);
  assert.equal(testIds(await search(farmer, next)).length, 5, 'Other dates must remain available');
  console.log('PASS concurrent acceptance capped at two; booked workers hidden on booked date only');
  const acceptedIndex = replies.findIndex((reply) => reply.status === 201);
  const cancel = await call('/requests/bookings/' + id + '/' + workers[acceptedIndex].id + '/cancel', {
    method: 'POST', token: farmer.token, key: randomUUID(), body: { userId: farmer.id, reason: 'plans_changed' },
  });
  assert.ok([200, 201].includes(cancel.status), JSON.stringify(cancel.data));
  assert.equal(testIds(await search(farmer, day)).length, 4, 'Cancelled booking should free that worker');
  console.log('PASS cancellation frees the worker on the booked date');
  const declinedRequest = await request(farmer, [workers[0]], 1, next);
  const declined = await call('/requests/' + declinedRequest + '/respond', {
    method: 'POST', token: workers[0].token, key: randomUUID(),
    body: { workerId: workers[0].id, status: 'declined', declineReason: 'not_available' },
  });
  assert.ok([200, 201].includes(declined.status), JSON.stringify(declined.data));
  assert.equal(testIds(await search(farmer, next)).length, 5, 'Declining must not hide the worker from future searches');
  console.log('PASS paginated counts and declined invitations');
}
run().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(async () => {
  try {
    // Delete only records created by this test and verified in the local DB.
    if (requests.length) await db.query('DELETE FROM labour_requests WHERE id = ANY($1::uuid[])', [requests]);
    if (users.length) await db.query('DELETE FROM users WHERE id = ANY($1::uuid[]) AND "firstName" = $2', [users.map((u) => u.id), 'AvailabilityTest']);
    console.log('Disposable test records cleaned up.');
  } catch (error) { console.error('Cleanup failed:', error.message); process.exitCode = 1; }
  await db.end();
});
