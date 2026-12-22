const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Client } = require('pg');

const apiBase = (process.env.FARMHANDS_API_URL || 'http://localhost:3000/api').replace(/\/$/, '');
const runId = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-12);
const phoneSeed = BigInt(runId.slice(-9));
function testPhone(offset) {
  const suffix = String(phoneSeed + BigInt(offset)).padStart(9, '0').slice(-9);
  return `9${suffix}`;
}
const farmerPhone = testPhone(1);
const workerPhone = testPhone(2);
const userIds = [];
const authTokens = new Map();
let defaultAuthToken = null;
const requestIds = [];
const uploadPaths = [];
let checks = 0;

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

function farmDate(offset = 0) {
  const date = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()));
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function farmDateFrom(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
}

function sameDayAvailabilityOpen() {
  const hour = Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(new Date()));
  return hour < 7;
}

function pass(label) {
  checks += 1;
  console.log(`PASS ${label}`);
}

async function call(route, { method = 'GET', body, expected, actorId, headers: suppliedHeaders } = {}) {
  const headers = { ...(suppliedHeaders || {}) };
  if (route !== '/auth/request-otp' && route !== '/auth/verify-otp') {
    const requestText = `${route} ${JSON.stringify(body ?? '')}`;
    const matchedUserId = actorId || userIds.find((userId) => requestText.includes(userId));
    const token = (matchedUserId && authTokens.get(matchedUserId)) || defaultAuthToken;
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let payload = body;
  if (body !== undefined && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(`${apiBase}${route}`, { method, headers, body: payload });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`${method} ${route}: ${message}`);
  }
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  const statuses = expected ?? (method === 'POST' ? 201 : 200);
  const allowed = Array.isArray(statuses) ? statuses : [statuses];
  assert.ok(
    allowed.includes(response.status),
    `${method} ${route}: expected HTTP ${allowed.join(' or ')}, got ${response.status}: ${typeof data === 'string' ? data : JSON.stringify(data)}`,
  );
  return { status: response.status, data, requestId: response.headers.get('x-request-id'), headers: response.headers };
}

function trackUpload(result, folder) {
  const url = result.data?.url;
  assert.equal(typeof url, 'string', `Expected uploaded file URL for ${folder}`);
  const key = result.data?.key;
  if (typeof key === 'string' && key.startsWith('private://')) {
    const privateParts = key.slice('private://'.length).split('/');
    uploadPaths.push(path.join(__dirname, '..', 'private-media', ...privateParts));
    return;
  }
  const fileName = path.basename(new URL(url, apiBase).pathname);
  uploadPaths.push(path.join(__dirname, '..', 'uploads', folder, fileName));
}

async function login(phone, label) {
  const requested = await call('/auth/request-otp', { method: 'POST', body: { phone } });
  assert.equal(requested.data.phone, phone);
  const verified = await call('/auth/verify-otp', { method: 'POST', body: { phone, otp: 'test-code' } });
  assert.ok(verified.data.user?.id);
  assert.ok(verified.data.token);
  userIds.push(verified.data.user.id);
  authTokens.set(verified.data.user.id, verified.data.token);
  if (!defaultAuthToken) defaultAuthToken = verified.data.token;
  pass(`${label} OTP request and development verification`);
  return verified.data.user.id;
}

async function configureTractorDriver(userId, firstName) {
  const result = await call(`/users/${userId}`, {
    method: 'PATCH',
    body: {
      roles: ['labour'],
      firstName,
      lastName: 'Flow',
      onboardingComplete: true,
      homeAddress: 'Test tractor base, Akloor',
      homeLatitude: 17.45,
      homeLongitude: 78.38,
      tractorServiceMode: 'tractor_driver',
      tractorOnline: false,
      tractorOnlineStartTime: '00:00',
      tractorOnlineEndTime: '23:59',
      tractorAvailableDates: [farmDate(), farmDate(1), farmDate(2)],
      tractorTravelBufferMinutes: 30,
      tractorInRepair: false,
      tractorBrand: 'Mahindra',
      tractorModel: '575 DI',
      tractorHorsepower: '45 HP',
      tractorAttachments: ['Plough'],
      tractorRateType: 'hour',
      tractorRate: 1200,
      tractorTravelRadius: 25,
      tractorLicenceStatus: 'approved',
      tractorIdStatus: 'approved',
    },
  });
  assert.equal(result.data.tractorServiceMode, 'tractor_driver');
  const activated = await call(`/users/${userId}`, {
    method: 'PATCH',
    body: { tractorOnline: true },
  });
  assert.equal(activated.data.tractorOnline, true);
}

async function cleanup() {
  if (userIds.length || requestIds.length) {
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
        await client.query('DELETE FROM "worker_reviews" WHERE "farmerId" = ANY($1::uuid[]) OR "workerId" = ANY($1::uuid[])', [userIds]);
        await client.query('DELETE FROM "saved_workers" WHERE "farmerId" = ANY($1::uuid[]) OR "workerId" = ANY($1::uuid[])', [userIds]);
        await client.query('DELETE FROM "worker_search_alerts" WHERE "farmerId" = ANY($1::uuid[])', [userIds]);
        await client.query('DELETE FROM "labour_groups" WHERE "leaderId" = ANY($1::uuid[])', [userIds]);
        await client.query('DELETE FROM "support_tickets" WHERE "requesterId" = ANY($1::uuid[])', [userIds]);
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
  for (const filePath of uploadPaths) {
    try {
      await fs.unlink(filePath);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

async function run() {
  const live = await call('/health/live', { expected: 200 });
  assert.equal(live.data.status, 'ok');
  assert.equal(live.data.service, 'farmhands-api');
  pass('liveness health check');
  assert.equal(live.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(live.headers.get('x-frame-options'), 'DENY');
  assert.equal(live.headers.get('referrer-policy'), 'no-referrer');
  await call('/auth/request-otp', {
    method: 'POST',
    body: { phone: `9${'1'.repeat(1_100_000)}` },
    expected: 413,
  });
  pass('security headers and bounded JSON body policy');
  assert.match(live.requestId || '', /^[a-zA-Z0-9._:-]{8,100}$/);
  pass('request correlation ID is returned');
  const ready = await call('/health/ready', { expected: 200 });
  assert.equal(ready.data.database, 'ok');
  pass('database readiness health check');
  assert.ok(ready.data.asyncJobs && typeof ready.data.asyncJobs === 'object');
  pass('readiness reports durable async job status');
  assert.ok(ready.data.metrics && typeof ready.data.metrics.requestCount === 'number');
  assert.ok(ready.data.metrics.statusCounts && typeof ready.data.metrics.statusCounts === 'object');
  pass('readiness reports in-process request metrics');
  const metrics = await call('/health/metrics', { expected: 200 });
  assert.equal(metrics.data.status, 'ok');
  assert.ok(metrics.data.metrics && typeof metrics.data.metrics.averageDurationMs === 'number');
  pass('metrics endpoint reports latency and status totals');
  const asyncJobs = await queryDatabase(`
    SELECT "jobKey", "type", "status"
    FROM "async_jobs"
    WHERE "jobKey" IN ('requests-maintenance', 'notifications-delivery')
  `);
  assert.equal(asyncJobs.length, 2);
  assert.ok(asyncJobs.every((job) => ['pending', 'processing', 'completed'].includes(job.status)));
  pass('durable maintenance and notification jobs are scheduled');
  const missingRoute = await call('/route-that-does-not-exist?latitude=17.1&longitude=78.3', { expected: 404 });
  assert.equal(missingRoute.data.statusCode, 404);
  assert.equal(missingRoute.data.requestId, missingRoute.requestId);
  assert.equal(typeof missingRoute.data.timestamp, 'string');
  assert.equal(missingRoute.data.path.includes('latitude'), false);
  assert.equal(missingRoute.data.path.includes('longitude'), false);
  pass('standard API error envelope includes request ID without query-string privacy leakage');

  const farmerId = await login(farmerPhone, 'farmer');
  const workerId = await login(workerPhone, 'labour');
  const outsiderId = await login(testPhone(3), 'outsider');
  const tractorDriverId = await login(testPhone(4), 'tractor driver');
  const backupTractorDriverId = await login(testPhone(5), 'backup tractor driver');
  await call('/auth/logout', { method: 'POST', actorId: outsiderId });
  await call(`/users/${outsiderId}`, { actorId: outsiderId, expected: 401 });
  const reauthenticatedOutsiderId = await login(testPhone(3), 'outsider session recovery');
  assert.equal(reauthenticatedOutsiderId, outsiderId);
  pass('server-side session revocation and re-authentication');
  await call('/auth/verify-otp', { method: 'POST', body: { otp: 'test-code' }, expected: 400 });
  await call('/auth/request-otp', { method: 'POST', body: { phone: farmerPhone, unexpected: 'must be rejected' }, expected: 400 });
  pass('authentication request validation');

  const farmer = await call(`/users/${farmerId}`);
  assert.equal(farmer.data.id, farmerId);
  const worker = await call(`/users/${workerId}`);
  assert.equal(worker.data.id, workerId);
  pass('farmer and labour profile reads');

  const supportTicket = await call('/support/tickets', {
    method: 'POST',
    body: { requesterId: farmerId, subject: 'API flow support test', message: 'I need help checking a request status.' },
  });
  assert.ok(supportTicket.data.id);
  assert.equal(supportTicket.data.status, 'open');
  const supportTickets = await call(`/support/tickets/${farmerId}`);
  assert.ok(supportTickets.data.some((ticket) => ticket.id === supportTicket.data.id && ticket.subject === 'API flow support test'));
  await call('/support/tickets', {
    method: 'POST',
    body: { requesterId: farmerId, subject: 'x', message: 'short' },
    expected: 400,
  });
  pass('support ticket create, history, and field validation');

  await call(`/users/${farmerId}`, {
    method: 'PATCH',
    body: {
      roles: ['farmer'],
      firstName: 'API_TEST_FARMER',
      lastName: 'Flow',
      onboardingComplete: true,
      preferredLanguage: 'en',
      homeAddress: 'Test farm, Akloor',
      farms: [{
        id: `test-farm-${runId}`,
        name: 'API Test Farm',
        acres: 2,
        crop: 'Maize',
        address: 'Test farm, Akloor',
        mapLink: null,
      }],
    },
  });
  const updatedWorker = await call(`/users/${workerId}`, {
    method: 'PATCH',
    body: {
      roles: ['labour'],
      firstName: 'API_TEST_WORKER',
      lastName: 'Flow',
      onboardingComplete: true,
      labourSkills: ['Harvesting crops', 'Seed sowing'],
      labourArea: 'Akloor',
      labourDailyRate: 600,
      labourTravelRadius: 25,
      labourAvailable: sameDayAvailabilityOpen(),
      labourShift: 'morning',
      labourAvailableDates: [
        ...(sameDayAvailabilityOpen() ? [farmDate()] : []),
        farmDate(1), farmDate(2), farmDate(3), farmDate(4), farmDate(5),
      ],
    },
  });
  assert.equal(updatedWorker.data.labourShift, 'morning');
  const persistedWorker = await call(`/users/${workerId}`);
  assert.equal(persistedWorker.data.labourShift, 'morning');
  await call(`/users/${workerId}`, { method: 'PATCH', body: { labourShift: 'evening' }, expected: 400 });
  if (!sameDayAvailabilityOpen()) {
    await call(`/users/${workerId}`, { method: 'PATCH', body: { labourAvailable: true }, expected: 400 });
    await call(`/users/${workerId}`, {
      method: 'PATCH',
      body: { labourAvailableDates: [farmDate(), farmDate(1), farmDate(2), farmDate(3), farmDate(4), farmDate(5)] },
      expected: 400,
    });
  }
  await call(`/users/${workerId}`, { method: 'PATCH', body: { labourTravelRadius: 501, }, expected: 400 });
  pass('profile updates and invalid field validation');

  await configureTractorDriver(tractorDriverId, 'API_TEST_TRACTOR');
  await configureTractorDriver(backupTractorDriverId, 'API_TEST_BACKUP_TRACTOR');
  pass('tractor driver profile and availability setup');

  const group = await call(`/groups/${workerId}`, {
    method: 'PUT',
    body: { name: 'API Test Crew', memberNames: ['Test Member'], availableMemberNames: [], workAsGroup: true },
  });
  assert.equal(group.data.size, 1);
  assert.deepEqual(group.data.availableMemberNames, []);
  const soloMemberSearch = await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}`);
  assert.equal(soloMemberSearch.data.workers.find((item) => item.id === workerId).groupSize, 1);
  const soloGroup = await call(`/groups/${workerId}`, {
    method: 'PUT',
    body: { name: 'API Test Crew', memberNames: ['Test Member'], availableMemberNames: ['Test Member'], workAsGroup: false },
  });
  assert.equal(soloGroup.data.size, 1);
  const readyGroup = await call(`/groups/${workerId}`, {
    method: 'PUT',
    body: { name: 'API Test Crew', memberNames: ['Test Member'], availableMemberNames: ['Test Member'], workAsGroup: true },
  });
  assert.equal(readyGroup.data.size, 2);
  const partiallyReadyGroup = await call(`/groups/${workerId}`, {
    method: 'PUT',
    body: {
      name: 'API Test Crew',
      memberNames: ['Test Member', 'Another Member'],
      availableMemberNames: ['Another Member'],
      workAsGroup: true,
    },
  });
  assert.equal(partiallyReadyGroup.data.size, 2);
  const partialCrewSearch = await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}`);
  assert.equal(partialCrewSearch.data.workers.find((item) => item.id === workerId).groupSize, 1);
  await call(`/groups/${workerId}`, {
    method: 'PUT',
    body: { name: 'API Test Crew', memberNames: ['Test Member'], availableMemberNames: ['Test Member'], workAsGroup: true },
  });
  const savedAvailability = await call(`/users/${workerId}`, {
    method: 'PATCH',
    body: { labourAvailableDates: [
      ...(sameDayAvailabilityOpen() ? [farmDate()] : []),
      farmDate(1), farmDate(2), farmDate(3), farmDate(4), farmDate(5),
      farmDate(6), farmDate(7), farmDate(8), farmDate(9),
    ], labourAvailablePeopleByDate: {
      [farmDate(1)]: 1,
      [farmDate(6)]: 2,
    } },
  });
  assert.equal(savedAvailability.data.labourAvailablePeopleByDate[farmDate(1)], 1);
  assert.equal(savedAvailability.data.labourAvailablePeopleByDate[farmDate(6)], 2);
  const updatedAvailability = await call(`/users/${workerId}`, {
    method: 'PATCH',
    body: { labourAvailablePeopleByDate: { [farmDate(1)]: 2 } },
  });
  assert.equal(updatedAvailability.data.labourAvailablePeopleByDate[farmDate(1)], 2);
  const restoredAvailability = await call(`/users/${workerId}`, {
    method: 'PATCH',
    body: { labourAvailablePeopleByDate: { [farmDate(1)]: 1 } },
  });
  assert.equal(restoredAvailability.data.labourAvailablePeopleByDate[farmDate(1)], 1);
  await call(`/users/${workerId}`, {
    method: 'PATCH',
    body: { labourAvailablePeopleByDate: { [farmDate(1)]: 31 } },
    expected: 400,
  });
  const newlyAvailableDateSearch = await call(`/workers?from=${farmDate(6)}&to=${farmDate(6)}`);
  assert.equal(newlyAvailableDateSearch.data.workers.find((item) => item.id === workerId).groupSize, 2);
  const existingDateSearch = await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}`);
  assert.equal(existingDateSearch.data.workers.find((item) => item.id === workerId).groupSize, 1);
  const fetchedGroup = await call(`/groups/${workerId}`);
  assert.equal(fetchedGroup.data.name, 'API Test Crew');
  assert.equal(fetchedGroup.data.workAsGroup, true);
  assert.deepEqual(fetchedGroup.data.availableMemberNames, ['Test Member']);
  await call(`/groups/${workerId}`, {
    method: 'PUT',
    body: { name: 'API Test Crew', memberNames: [''] },
    expected: 400,
  });
  await call(`/groups/${workerId}`, {
    method: 'PUT',
    body: { name: 'API Test Crew', memberNames: ['Same', 'same'] },
    expected: 400,
  });
  await call(`/groups/${farmerId}`, {
    method: 'PUT',
    body: { name: 'Invalid Farmer Group', memberNames: [] },
    expected: 403,
  });
  pass('labour group save, read, duplicate/blank roster validation, and farmer access rejection');

  const options = await call(`/requests/options?farmerId=${farmerId}`);
  assert.ok(options.data.workTypes.includes('Harvesting crops'));
  assert.ok(options.data.farms.some((farm) => farm.id === `test-farm-${runId}`));
  pass('request form options');

  await call(`/requests/options?farmerId=${workerId}`, { actorId: workerId, expected: 403 });
  await call('/requests', {
    method: 'POST',
    actorId: workerId,
    body: {
      title: 'Unauthorized labour request',
      workType: 'Harvesting',
      crop: 'Maize',
      farmLocationId: null,
      area: 'Akloor',
      startDate: farmDate(1),
      endDate: farmDate(1),
      peopleNeeded: 1,
      payPerDay: 600,
      farmerId: workerId,
      workerIds: [farmerId],
    },
    expected: 403,
  });
  pass('labour profiles cannot load farmer request options or create farmer requests');

  await call(`/requests?status=open`, { actorId: workerId, expected: 403 });
  await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}`, { actorId: workerId, expected: 403 });
  pass('labour profiles cannot access farmer request lists or worker search');

  const searchAlert = await call('/workers/alerts', {
    method: 'POST',
    body: { farmerId, from: farmDate(5), to: farmDate(5), skill: 'Harvesting crops' },
  });
  assert.equal(searchAlert.data.saved, true);
  await call('/workers/alerts', {
    method: 'POST',
    body: { farmerId, from: farmDate(5), to: farmDate(5), latitude: 12, maxDistanceKm: 20 },
    expected: 400,
  });
  pass('worker search alerts and invalid coordinate validation');

  const initialSearch = await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}&farmerId=${farmerId}&query=API_TEST_WORKER`);
  const workerInSearch = initialSearch.data.workers.find((item) => item.id === workerId && item.available);
  assert.ok(workerInSearch);
  assert.equal(workerInSearch.groupSize, 1);
  const dateAvailability = initialSearch.data.availabilityByDate.find((item) => item.date === farmDate(1));
  assert.ok(dateAvailability);
  assert.equal(dateAvailability.peopleCount, 1);
  assert.equal(dateAvailability.workerCount, 1);
  assert.equal(initialSearch.data.availablePeopleCount, 1);
  const pagedSearch = await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}&farmerId=${farmerId}&page=1&pageSize=1`);
  assert.equal(pagedSearch.data.page, 1);
  assert.equal(pagedSearch.data.pageSize, 1);
  assert.ok(Array.isArray(pagedSearch.data.workers));
  assert.equal(typeof pagedSearch.data.hasMore, 'boolean');
  assert.equal(pagedSearch.data.nextPage, pagedSearch.data.hasMore ? 2 : null);
  const secondPage = await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}&farmerId=${farmerId}&page=2&pageSize=1`);
  assert.equal(secondPage.data.page, 2);
  assert.ok(Array.isArray(secondPage.data.workers));
  await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}&page=0`, { expected: 400 });
  await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}&pageSize=101`, { expected: 400 });
  pass('worker search pagination metadata, bounded page size, and invalid page validation');
  const twoKmLongitude = 2 * Math.asin(Math.sin(2 / (2 * 6371))) * 180 / Math.PI;
  await call(`/users/${workerId}`, {
    method: 'PATCH',
    body: { labourLatitude: 0, labourLongitude: twoKmLongitude, labourTravelRadius: 25 },
  });
  const withinThreeKmSearch = await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}&latitude=0&longitude=0&maxDistanceKm=3`);
  assert.ok(withinThreeKmSearch.data.workers.some((item) => item.id === workerId));
  assert.ok(withinThreeKmSearch.data.rangeCounts['3'] > 0);
  assert.ok(withinThreeKmSearch.data.rangeCounts['5'] >= withinThreeKmSearch.data.rangeCounts['3']);
  const exactFiveKmLongitude = 2 * Math.asin(Math.sin(5 / (2 * 6371))) * 180 / Math.PI;
  await call(`/users/${workerId}`, {
    method: 'PATCH',
    body: { labourLatitude: 0, labourLongitude: exactFiveKmLongitude, labourTravelRadius: 25 },
  });
  const exactFiveKmSearch = await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}&latitude=0&longitude=0&maxDistanceKm=5`);
  const exactFiveKmWorker = exactFiveKmSearch.data.workers.find((item) => item.id === workerId);
  assert.ok(exactFiveKmWorker, 'A worker exactly 5 km away should be included in the 5 km range.');
  assert.equal(exactFiveKmWorker.distanceKm, 5);
  assert.ok(exactFiveKmSearch.data.rangeCounts['5'] >= exactFiveKmSearch.data.rangeCounts['3']);
  assert.equal(typeof exactFiveKmSearch.data.unlocatedCount, 'number');
  await call(`/users/${workerId}`, { method: 'PATCH', body: { labourTravelRadius: 3 } });
  const travelRadiusSearch = await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}&latitude=0&longitude=0&maxDistanceKm=5`);
  assert.ok(!travelRadiusSearch.data.workers.some((item) => item.id === workerId), 'A worker outside their travel radius should not be shown.');
  await call(`/users/${workerId}`, { method: 'PATCH', body: { labourTravelRadius: 25 } });
  await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}&latitude=0&longitude=0&maxDistanceKm=4`, { expected: 400 });
  pass('distance range boundary, range counts, worker travel radius, and fixed-range validation');
  const laterGroupSearch = await call(`/workers?from=${farmDate(6)}&to=${farmDate(6)}&farmerId=${farmerId}`);
  assert.equal(laterGroupSearch.data.workers.find((item) => item.id === workerId).groupSize, 2);
  assert.equal(laterGroupSearch.data.availabilityByDate.find((item) => item.date === farmDate(6)).peopleCount, 2);
  assert.equal(workerInSearch.labourShift, 'morning');
  const todaySearch = await call(`/workers?from=${farmDate()}&to=${farmDate()}&farmerId=${farmerId}`);
  const workerToday = todaySearch.data.workers.find((item) => item.id === workerId);
  assert.ok(workerToday);
  assert.equal(workerToday.available, sameDayAvailabilityOpen());
  assert.equal(workerToday.availableDates.includes(farmDate()), sameDayAvailabilityOpen());
  await call(`/workers?from=${farmDate(3)}&to=${farmDate(1)}`, { expected: 400 });
  await call(`/workers?from=${farmDate(1)}&to=${farmDate(1)}&maxDistanceKm=10`, { expected: 400 });
  pass('worker search availability and invalid date range');

  await call(`/workers/${farmerId}/saved/${workerId}`, {
    method: 'PUT',
    body: { notifyWhenAvailable: false },
  });
  await call(`/workers/${farmerId}/saved/${workerId}/alerts`, {
    method: 'PATCH',
    body: { notifyWhenAvailable: true },
  });
  const savedWorkers = await call(`/workers/${farmerId}/saved`);
  assert.ok(savedWorkers.data.some((item) => item.id === workerId && item.notifyWhenAvailable));
  await call(`/workers/${farmerId}/saved?freeToday=true`);
  await call(`/workers/${farmerId}/saved/${workerId}`, { method: 'DELETE' });
  await call(`/workers/${farmerId}/saved/${workerId}/alerts`, {
    method: 'PATCH',
    body: { notifyWhenAvailable: false },
    expected: 404,
  });
  await call(`/workers/${farmerId}/saved/${workerId}`, { method: 'DELETE', expected: 404 });
  pass('saved worker add, list, filter, alert update, delete, and missing-record validation');

  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l0sAAAAASUVORK5CYII=',
    'base64',
  );
  const profileForm = new FormData();
  profileForm.append('file', new Blob([image], { type: 'image/png' }), 'api-test.png');
  const profileUpload = await call(`/users/${workerId}/profile-image`, { method: 'POST', body: profileForm });
  trackUpload(profileUpload, 'profile-images');
  assert.match(profileUpload.data.url, /\/media\/profile-images\//);
  assert.match(profileUpload.data.key, /^private:\/\/profile-images\//);
  const signedProfileUrl = new URL(profileUpload.data.url, apiBase);
  const signedProfileResponse = await fetch(signedProfileUrl);
  assert.equal(signedProfileResponse.status, 200);
  const tamperedProfileUrl = new URL(signedProfileUrl);
  tamperedProfileUrl.searchParams.set('signature', 'tampered');
  const tamperedProfileResponse = await fetch(tamperedProfileUrl);
  assert.equal(tamperedProfileResponse.status, 403);
  await call(`/users/${workerId}`, {
    method: 'PATCH',
    body: { profileImageUrl: profileUpload.data.url },
  });
  const profileWithPrivateImage = await call(`/users/${workerId}`);
  assert.match(profileWithPrivateImage.data.profileImageUrl, /\/media\/profile-images\//);
  assert.ok(Number(profileWithPrivateImage.headers.get('x-ratelimit-limit')) > 0, 'Expected rate-limit response headers');
  const requestForm = new FormData();
  requestForm.append('file', new Blob([image], { type: 'image/png' }), 'api-test.png');
  const requestImage = await call('/requests/image', { method: 'POST', body: requestForm });
  trackUpload(requestImage, 'request-images');
  assert.match(requestImage.data.url, /\/media\/request-images\//);
  const signedRequestUrl = new URL(requestImage.data.url, apiBase);
  const signedRequestResponse = await fetch(signedRequestUrl);
  assert.equal(signedRequestResponse.status, 200);
  const invalidProfileForm = new FormData();
  invalidProfileForm.append('file', new Blob(['not an image'], { type: 'text/plain' }), 'api-test.txt');
  await call(`/users/${workerId}/profile-image`, { method: 'POST', body: invalidProfileForm, expected: 400 });
  const invalidRequestForm = new FormData();
  invalidRequestForm.append('file', new Blob(['not an image'], { type: 'text/plain' }), 'api-test.txt');
  await call('/requests/image', { method: 'POST', body: invalidRequestForm, expected: 400 });
  const fakePngProfileForm = new FormData();
  fakePngProfileForm.append('file', new Blob(['not a PNG'], { type: 'image/png' }), 'api-test.png');
  await call(`/users/${workerId}/profile-image`, { method: 'POST', body: fakePngProfileForm, expected: 400 });
  await call('/requests/image', { method: 'POST', body: new FormData(), expected: 400 });
  pass('profile and request image upload, signed access, byte validation, and missing/invalid-file validation');

  await call('/places/autocomplete?input=');
  await call('/places/reverse-geocode?latitude=91&longitude=200', { expected: 400 });
  await call('/places/bad%20id', { expected: 502 });
  pass('places empty-input and local validation cases (no external Places requests made)');

  const createRequest = async (label, startDate, endDate = startDate) => {
    const result = await call('/requests', {
      method: 'POST',
      body: {
        title: `API Test ${label}`,
        workType: 'Harvesting',
        crop: 'Maize',
        farmLocationId: `test-farm-${runId}`,
        area: 'Akloor',
        startDate,
        endDate,
        peopleNeeded: 2,
        payPerDay: 600,
        farmerId,
        workerIds: [workerId],
      },
    });
    requestIds.push(result.data.id);
    return result.data;
  };

  if (!sameDayAvailabilityOpen()) {
    const lateSameDayRequest = await call('/requests', {
      method: 'POST',
      body: {
        title: 'API Test late same-day request',
        workType: 'Harvesting',
        crop: 'Maize',
        area: 'Akloor',
        startDate: farmDate(),
        endDate: farmDate(),
        peopleNeeded: 1,
        payPerDay: 600,
        farmerId,
        workerIds: [workerId],
      },
      expected: 400,
    });
    assert.match(lateSameDayRequest.data.message, /before 7:00 a\.m\./i);
  }

  const acceptedRequest = await createRequest('accepted booking', farmDate(6));
  await new Promise((resolve) => setTimeout(resolve, 150));
  const outboxRows = await queryDatabase(`
    SELECT "status", "recipientIds", "payload"->'data'->>'requestId' AS "requestId"
    FROM "notification_outbox"
    WHERE "payload"->'data'->>'requestId' = $1
    ORDER BY "createdAt" DESC
    LIMIT 1
  `, [acceptedRequest.id]);
  assert.equal(outboxRows.length, 1);
  assert.ok(['pending', 'processing', 'sent', 'failed'].includes(outboxRows[0].status));
  assert.ok(outboxRows[0].recipientIds.includes(workerId));
  pass('request notification is persisted in the durable outbox');
  const idempotentCreateBody = {
    title: 'API Test idempotent create',
    workType: 'Harvesting',
    crop: 'Maize',
    farmLocationId: `test-farm-${runId}`,
    area: 'Akloor',
    startDate: farmDate(4),
    endDate: farmDate(4),
    peopleNeeded: 1,
    payPerDay: 600,
    farmerId,
    workerIds: [workerId],
  };
  const createKey = `api-test-create-${runId}`;
  const firstIdempotentCreate = await call('/requests', {
    method: 'POST',
    body: idempotentCreateBody,
    headers: { 'Idempotency-Key': createKey },
  });
  const replayedIdempotentCreate = await call('/requests', {
    method: 'POST',
    body: idempotentCreateBody,
    headers: { 'Idempotency-Key': createKey },
  });
  assert.equal(replayedIdempotentCreate.data.id, firstIdempotentCreate.data.id);
  requestIds.push(firstIdempotentCreate.data.id);
  const changedPayloadReplay = await call('/requests', {
    method: 'POST',
    body: { ...idempotentCreateBody, title: 'API Test changed payload' },
    headers: { 'Idempotency-Key': createKey },
    expected: 409,
  });
  assert.match(changedPayloadReplay.data.message, /different request/i);
  pass('idempotent request create replay and changed-payload conflict');
  const sameDateSearch = await call(`/workers?from=${farmDate(6)}&to=${farmDate(6)}&farmerId=${farmerId}`);
  assert.ok(!sameDateSearch.data.workers.some((item) => item.id === workerId),
    'A worker should be hidden on dates covered by a request sent by this farmer.');
  const otherDateSearch = await call(`/workers?from=${farmDate(2)}&to=${farmDate(2)}&farmerId=${farmerId}`);
  assert.ok(otherDateSearch.data.workers.some((item) => item.id === workerId && item.available),
    'A worker should remain visible to this farmer on dates not covered by their request.');
  const overlappingRequest = await createRequest('overlapping booking request', farmDate(6));
  const allRequests = await call('/requests?status=open');
  assert.ok(allRequests.data.some((item) => item.id === acceptedRequest.id));
  const pendingWorkerRequests = await call(`/requests/worker/${workerId}?bucket=new`);
  const pendingWorkerRequest = pendingWorkerRequests.data.find((item) => item.request.id === acceptedRequest.id);
  assert.ok(pendingWorkerRequest);
  assert.equal(pendingWorkerRequest.maxAcceptingPeople, 2);
  const farmerPending = await call(`/requests/bookings/${farmerId}?role=farmer&bucket=pending`);
  const pendingRequest = farmerPending.data.find((item) => item.request.id === acceptedRequest.id);
  assert.ok(pendingRequest);
  assert.equal(pendingRequest.worker.phone, undefined);
  await call(`/requests/bookings/${acceptedRequest.id}/${workerId}?userId=${farmerId}`, { expected: 404 });

  await call(`/requests/${acceptedRequest.id}/respond`, {
    method: 'POST',
    body: { workerId, status: 'accepted' },
  });
  await call(`/requests/${acceptedRequest.id}/respond`, {
    method: 'POST',
    body: { workerId, status: 'accepted' },
    expected: 400,
  });
  const responseKey = `api-test-response-${runId}`;
  const idempotentResponseBody = { workerId, status: 'accepted' };
  const firstIdempotentResponse = await call(`/requests/${firstIdempotentCreate.data.id}/respond`, {
    method: 'POST',
    body: idempotentResponseBody,
    headers: { 'Idempotency-Key': responseKey },
  });
  const replayedIdempotentResponse = await call(`/requests/${firstIdempotentCreate.data.id}/respond`, {
    method: 'POST',
    body: idempotentResponseBody,
    headers: { 'Idempotency-Key': responseKey },
  });
  assert.deepEqual(replayedIdempotentResponse.data, firstIdempotentResponse.data);
  await call(`/requests/${firstIdempotentCreate.data.id}/respond`, {
    method: 'POST',
    body: { workerId, status: 'declined', declineReason: 'too_far' },
    headers: { 'Idempotency-Key': responseKey },
    expected: 409,
  });
  pass('idempotent accept replay and same-key payload conflict');
  const workerAccepted = await call(`/requests/worker/${workerId}?bucket=accepted`);
  assert.ok(workerAccepted.data.some((item) => item.request.id === acceptedRequest.id && item.bookingStatus === 'confirmed'));
  const workerPastAfterAccept = await call(`/requests/worker/${workerId}?bucket=past`);
  assert.ok(workerPastAfterAccept.data.some((item) =>
    item.request.id === overlappingRequest.id
      && item.responseStatus === 'declined'
      && item.declineReason === 'already_booked'));
  const farmerPastAfterAccept = await call(`/requests/bookings/${farmerId}?role=farmer&bucket=past`);
  assert.ok(farmerPastAfterAccept.data.some((item) =>
    item.request.id === overlappingRequest.id
      && item.responseStatus === 'declined'
      && item.declineReason === 'already_booked'));
  const farmerPendingAfterAccept = await call(`/requests/bookings/${farmerId}?role=farmer&bucket=pending`);
  assert.ok(!farmerPendingAfterAccept.data.some((item) => item.request.id === overlappingRequest.id));
  await call(`/requests/bookings/${workerId}?role=labour&bucket=upcoming`);
  await call(`/requests/bookings/${workerId}?role=labour&bucket=pending`);
  const farmerBookings = await call(`/requests/bookings/${farmerId}?role=farmer&bucket=upcoming`);
  assert.ok(farmerBookings.data.some((item) =>
    item.request.id === acceptedRequest.id && item.booking.status === 'confirmed' && item.booking.peopleCount === 2));
  const bookingDetails = await call(`/requests/bookings/${acceptedRequest.id}/${workerId}?userId=${farmerId}`);
  assert.equal(bookingDetails.data.booking.status, 'confirmed');
  assert.equal(bookingDetails.data.booking.peopleCount, 2);
  assert.equal(bookingDetails.data.worker.phone, workerPhone);
  const initialMessages = await call(`/requests/bookings/${acceptedRequest.id}/${workerId}/messages?userId=${farmerId}`);
  assert.ok(Array.isArray(initialMessages.data));
  const sentMessage = await call(`/requests/bookings/${acceptedRequest.id}/${workerId}/messages`, {
    method: 'POST',
    body: { userId: farmerId, message: 'Please call when you reach the farm gate.' },
  });
  assert.equal(sentMessage.data.senderId, farmerId);
  const workerMessages = await call(`/requests/bookings/${acceptedRequest.id}/${workerId}/messages?userId=${workerId}`);
  assert.ok(workerMessages.data.some((item) => item.id === sentMessage.data.id));
  pass('booking chat read and send flow');
  await call(`/requests/bookings/${acceptedRequest.id}/${workerId}?userId=${outsiderId}`, { expected: 403, actorId: outsiderId });
  await call(`/requests/bookings/${acceptedRequest.id}/${workerId}/cancel`, {
    method: 'POST',
    body: { userId: outsiderId, reason: 'plans_changed' },
    expected: 403,
    actorId: outsiderId,
  });

  const bookedDateSearch = await call(`/workers?from=${farmDate(6)}&to=${farmDate(6)}&farmerId=${farmerId}`);
  assert.ok(!bookedDateSearch.data.workers.some((item) => item.id === workerId));
  assert.ok(bookedDateSearch.data.bookedWorkerIds.includes(workerId));
  const laterDateSearch = await call(`/workers?from=${farmDate(2)}&to=${farmDate(2)}&farmerId=${farmerId}`);
  assert.ok(laterDateSearch.data.workers.some((item) => item.id === workerId && item.available));
  const conflicts = await call('/requests', {
    method: 'POST',
    body: {
      title: 'API Test duplicate date',
      workType: 'Harvesting',
      crop: 'Maize',
      area: 'Akloor',
      startDate: farmDate(6),
      endDate: farmDate(6),
      peopleNeeded: 1,
      payPerDay: 600,
      farmerId,
      workerIds: [workerId],
    },
    expected: 400,
  });
  assert.match(conflicts.data.message, /confirmed booking/i);
  pass('availability-based headcount confirmation, booking views, duplicate response, date exclusion, and booking conflict validation');

  const alerts = await call(`/workers/${farmerId}/alerts`);
  assert.ok(alerts.data.some((item) => item.type === 'accepted' && item.requestId === acceptedRequest.id));
  assert.ok(alerts.data.some((item) => item.type === 'availability'));
  pass('farmer alerts include accepted booking and saved search');

  await call(`/requests/bookings/${acceptedRequest.id}/${workerId}/cancel`, {
    method: 'POST',
    body: { userId: farmerId, reason: 'plans_changed' },
  });
  const reopenedDateSearch = await call(`/workers?from=${farmDate(6)}&to=${farmDate(6)}`);
  assert.ok(reopenedDateSearch.data.workers.some((item) => item.id === workerId && item.available));
  await call(`/requests/bookings/${acceptedRequest.id}/${workerId}/cancel`, {
    method: 'POST',
    body: { userId: farmerId, reason: 'plans_changed' },
    expected: 400,
  });
  pass('booking cancellation and availability restoration');

  const declinedRequest = await createRequest('declined request', farmDate(7));
  await call(`/requests/${declinedRequest.id}/respond`, {
    method: 'POST',
    body: { workerId, status: 'declined', declineReason: 'too_far' },
  });
  await call(`/requests/${declinedRequest.id}/respond`, {
    method: 'POST',
    body: { workerId, status: 'accepted' },
    expected: 400,
  });
  const workerPast = await call(`/requests/worker/${workerId}?bucket=past`);
  assert.ok(workerPast.data.some((item) => item.request.id === declinedRequest.id && item.responseStatus === 'declined'));
  pass('worker decline and past request flow');

  const closedRequest = await createRequest('repeat request', farmDate(8));
  await call(`/requests/${closedRequest.id}/cancel`, {
    method: 'POST',
    body: { userId: farmerId, reason: 'dates_changed' },
  });
  const repeatedRequest = await call(`/requests/${closedRequest.id}/repeat`, {
    method: 'POST',
    body: { farmerId, workerId },
  });
  requestIds.push(repeatedRequest.data.id);
  assert.equal(repeatedRequest.data.status, 'open');
  const repeatedPending = await call(`/requests/worker/${workerId}?bucket=new`);
  assert.ok(repeatedPending.data.some((item) => item.request.id === repeatedRequest.data.id));
  pass('open request cancellation and repeat flow');

  const reviewRequest = await createRequest('completed review', farmDate(9));
  await call(`/requests/${reviewRequest.id}/respond`, {
    method: 'POST',
    body: { workerId, status: 'accepted' },
  });
  const db = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'farmhands',
    password: process.env.DB_PASSWORD || 'farmhands',
    database: process.env.DB_DATABASE || 'farmhands',
  });
  await db.connect();
  try {
    await db.query('UPDATE "labour_requests" SET "startDate"=$2::date, "endDate"=$2::date WHERE "id"=$1::uuid', [
      reviewRequest.id,
      farmDate(-2),
    ]);
  } finally {
    await db.end();
  }
  const canRate = await call(`/workers/reviews/${reviewRequest.id}/${workerId}?farmerId=${farmerId}`);
  assert.equal(canRate.data.canRate, true);
  await call('/workers/reviews', {
    method: 'POST',
    body: {
      requestId: reviewRequest.id,
      workerId,
      farmerId,
      rating: 5,
      attendanceStatus: 'all_attended',
      peopleAttended: 1,
      tags: [],
    },
    expected: 400,
  });
  await call('/workers/reviews', {
    method: 'POST',
    body: {
      requestId: reviewRequest.id,
      workerId,
      farmerId,
      rating: 5,
      attendanceStatus: 'all_attended',
      peopleAttended: 2,
      comment: 'API flow test review',
      tags: ['on_time', 'hard_working'],
      saveWorker: true,
    },
  });
  await call('/workers/reviews', {
    method: 'POST',
    body: {
      requestId: reviewRequest.id,
      workerId,
      farmerId,
      rating: 5,
      attendanceStatus: 'all_attended',
      peopleAttended: 2,
      tags: [],
    },
    expected: 400,
  });
  const savedAfterReview = await call(`/workers/${farmerId}/saved`);
  assert.ok(savedAfterReview.data.some((item) => item.id === workerId));
  const canRateFarmer = await call(`/workers/farmer-reviews/booking/${reviewRequest.id}/${workerId}?workerId=${workerId}`);
  assert.equal(canRateFarmer.data.canRate, true);
  await call('/workers/farmer-reviews', {
    method: 'POST',
    actorId: workerId,
    body: {
      requestId: reviewRequest.id,
      workerId,
      farmerId,
      rating: 5,
      comment: 'API flow test farmer rating',
      paymentStatus: 'paid',
      tags: ['clear_instructions', 'good_farm'],
    },
  });
  const farmerRatingSummary = await call(`/workers/farmer-reviews/${farmerId}/summary`);
  assert.ok(farmerRatingSummary.data.reviews.some((item) => item.comment === 'API flow test farmer rating'));
  pass('labour rating farmer and farmer rating summary');
  const pastBookings = await call(`/requests/bookings/${farmerId}?role=farmer&bucket=past`);
  assert.ok(pastBookings.data.some((item) => item.request.id === reviewRequest.id && item.booking.status === 'completed'));
  pass('completed booking, review submission, duplicate review rejection, save worker, and past booking');

  // Keep this deterministic even when the suite runs near midnight. A short
  // Date.now()+5m offer can cross the driver's configured online window.
  const tractorStartAt = new Date(`${farmDate(1)}T08:00:00+05:30`);
  const tractorEndAt = new Date(tractorStartAt.getTime() + 60 * 60 * 1000);
  const tractorRequest = await call('/requests', {
    method: 'POST',
    body: {
      serviceType: 'tractor',
      tractorServiceMode: 'tractor_driver',
      title: 'API Test tractor booking',
      workType: 'Ploughing',
      crop: 'Paddy',
      farmLocationId: `test-farm-${runId}`,
      area: 'Akloor',
      startDate: farmDateFrom(tractorStartAt),
      endDate: farmDateFrom(tractorEndAt),
      startAt: tractorStartAt.toISOString(),
      durationHours: 1,
      peopleNeeded: 1,
      payPerDay: 1200,
      farmerId,
      workerIds: [tractorDriverId],
    },
  });
  requestIds.push(tractorRequest.data.id);
  const tractorRecipient = await call(`/requests/worker/${tractorDriverId}?bucket=new`);
  assert.ok(tractorRecipient.data.some((item) => item.request.id === tractorRequest.data.id));
  await call(`/requests/${tractorRequest.data.id}/respond`, {
    method: 'POST',
    body: { workerId: tractorDriverId, status: 'accepted' },
  });
  const tractorLocation = await call(`/users/${tractorDriverId}/tractor-location`, {
    method: 'POST',
    body: { latitude: 17.451, longitude: 78.381 },
  });
  assert.equal(tractorLocation.data.updated, true);
  const tractorAcceptedDetails = await call(`/requests/bookings/${tractorRequest.data.id}/${tractorDriverId}?userId=${farmerId}`);
  assert.equal(tractorAcceptedDetails.data.booking.tractorProgress, 'accepted');
  const tractorProgressClient = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'farmhands',
    password: process.env.DB_PASSWORD || 'farmhands',
    database: process.env.DB_DATABASE || 'farmhands',
  });
  await tractorProgressClient.connect();
  await tractorProgressClient.query('UPDATE "labour_requests" SET "startAt" = NOW() WHERE "id" = $1', [tractorRequest.data.id]);
  await tractorProgressClient.end();
  await call(`/requests/bookings/${tractorRequest.data.id}/${tractorDriverId}/progress`, {
    method: 'POST',
    body: { userId: tractorDriverId, progress: 'on_the_way' },
  });
  const tractorOnTheWay = await call(`/requests/bookings/${tractorRequest.data.id}/${tractorDriverId}?userId=${farmerId}`);
  assert.equal(tractorOnTheWay.data.booking.tractorProgress, 'on_the_way');
  assert.equal(tractorOnTheWay.data.tractorLiveLocation.trackingActive, true);
  assert.equal(tractorOnTheWay.data.tractorLiveLocation.driverLocation.latitude, 17.451);
  for (const progress of ['arrived', 'working', 'done']) {
    await call(`/requests/bookings/${tractorRequest.data.id}/${tractorDriverId}/progress`, {
      method: 'POST',
      body: { userId: tractorDriverId, progress },
    });
  }
  const completedTractor = await call(`/requests/bookings/${tractorRequest.data.id}/${tractorDriverId}?userId=${farmerId}`);
  assert.equal(completedTractor.data.booking.status, 'completed');
  assert.equal(completedTractor.data.booking.tractorProgress, 'done');

  const concurrentTractorStartAt = new Date(`${farmDate(2)}T08:00:00+05:30`);
  const concurrentTractorRequest = await call('/requests', {
    method: 'POST',
    body: {
      serviceType: 'tractor',
      tractorServiceMode: 'tractor_driver',
      title: 'API Test concurrent tractor acceptance',
      workType: 'Ploughing',
      crop: 'Paddy',
      farmLocationId: `test-farm-${runId}`,
      area: 'Akloor',
      startDate: farmDateFrom(concurrentTractorStartAt),
      endDate: farmDateFrom(concurrentTractorStartAt),
      startAt: concurrentTractorStartAt.toISOString(),
      durationHours: 1,
      peopleNeeded: 1,
      payPerDay: 1200,
      farmerId,
      workerIds: [tractorDriverId, backupTractorDriverId],
    },
  });
  requestIds.push(concurrentTractorRequest.data.id);
  const concurrentResponses = await Promise.all([
    call(`/requests/${concurrentTractorRequest.data.id}/respond`, {
      method: 'POST',
      body: { workerId: tractorDriverId, status: 'accepted' },
      headers: { 'Idempotency-Key': `api-test-concurrent-a-${runId}` },
      expected: [201, 400],
    }),
    call(`/requests/${concurrentTractorRequest.data.id}/respond`, {
      method: 'POST',
      body: { workerId: backupTractorDriverId, status: 'accepted' },
      headers: { 'Idempotency-Key': `api-test-concurrent-b-${runId}` },
      expected: [201, 400],
    }),
  ]);
  assert.equal(concurrentResponses.filter((response) => response.status === 201).length, 1);
  const concurrentBookings = await call(`/requests/bookings/${farmerId}?role=farmer&bucket=upcoming`);
  assert.equal(concurrentBookings.data.filter((item) => item.request.id === concurrentTractorRequest.data.id).length, 1);
  pass('concurrent tractor acceptance creates one booking');

  const declinedTractorRequest = await call('/requests', {
    method: 'POST',
    body: {
      serviceType: 'tractor',
      tractorServiceMode: 'tractor_driver',
      title: 'API Test declined tractor booking',
      workType: 'Ploughing',
      crop: 'Paddy',
      farmLocationId: `test-farm-${runId}`,
      area: 'Akloor',
      startDate: farmDate(1),
      endDate: farmDate(1),
      startAt: new Date(`${farmDate(1)}T09:00:00+05:30`).toISOString(),
      durationHours: 1,
      peopleNeeded: 1,
      payPerDay: 1200,
      farmerId,
      workerIds: [backupTractorDriverId],
    },
  });
  requestIds.push(declinedTractorRequest.data.id);
  await call(`/requests/${declinedTractorRequest.data.id}/respond`, {
    method: 'POST',
    body: { workerId: backupTractorDriverId, status: 'declined', declineReason: 'too_far' },
  });
  const declinedTractorPast = await call(`/requests/worker/${backupTractorDriverId}?bucket=past`);
  assert.ok(declinedTractorPast.data.some((item) => item.request.id === declinedTractorRequest.data.id && item.responseStatus === 'declined'));
  pass('tractor accept, decline, progress milestones, live location, and completed booking');

  await call(`/requests/bookings/${acceptedRequest.id}/${workerId}?userId=${farmerId}`);
  await call(`/requests/${requestIds[0]}/repeat`, {
    method: 'POST',
    body: { farmerId, workerId },
    expected: 400,
  });

  console.log(`\nAPI flow test passed: ${checks} checks.`);
}

run()
  .catch((error) => {
    console.error(`\nAPI flow test failed after ${checks} checks: ${error.stack || error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await cleanup();
      console.log('Temporary API test accounts, records, and uploads cleaned up.');
    } catch (error) {
      console.error(`Test cleanup failed; inspect only this run's test data: ${error.stack || error.message}`);
      process.exitCode = 1;
    }
  });
