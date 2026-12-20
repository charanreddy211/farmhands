const assert = require('node:assert/strict');
const { Client } = require('pg');

const apiBase = (process.env.FARMHANDS_API_URL || 'http://localhost:3000/api').replace(/\/$/, '');
const runId = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-12);
const testPhone = (suffix) => `9${runId.slice(-8)}${suffix}`;
const userIds = [];
const authTokens = new Map();
let defaultAuthToken = null;
const requestIds = [];
let checks = 0;

function farmDate(offset = 0) {
  const date = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()));
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function farmDateAt(value) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(value));
}

function pass(label) {
  checks += 1;
  console.log(`PASS ${label}`);
}

async function call(route, { method = 'GET', body, expected, actorId } = {}) {
  const headers = {};
  if (!route.startsWith('/auth/')) {
    const requestText = `${route} ${JSON.stringify(body ?? '')}`;
    const matchedUserId = actorId || userIds.find((userId) => requestText.includes(userId));
    const token = (matchedUserId && authTokens.get(matchedUserId)) || defaultAuthToken;
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  let payload = body;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${apiBase}${route}`, { method, headers, body: payload });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  const allowed = expected ?? (method === 'POST' ? 201 : 200);
  assert.ok(
    (Array.isArray(allowed) ? allowed : [allowed]).includes(response.status),
    `${method} ${route}: expected HTTP ${allowed}, got ${response.status}: ${typeof data === 'string' ? data : JSON.stringify(data)}`,
  );
  return data;
}

async function login(phone) {
  await call('/auth/request-otp', { method: 'POST', body: { phone } });
  const result = await call('/auth/verify-otp', { method: 'POST', body: { phone, otp: 'test-code' } });
  assert.ok(result.user?.id);
  userIds.push(result.user.id);
  authTokens.set(result.user.id, result.token);
  if (!defaultAuthToken) defaultAuthToken = result.token;
  return result.user.id;
}

async function createTractorOffer({ farmerId, farmId, workerIds, startAt, date, title, tractorServiceMode = 'tractor_driver' }) {
  const request = await call('/requests', {
    method: 'POST',
    body: {
      serviceType: 'tractor',
      tractorServiceMode,
      title,
      workType: 'Ploughing',
      crop: 'Tractor work',
      farmLocationId: farmId,
      area: 'API test farm',
      startDate: date,
      endDate: farmDateAt(new Date(new Date(startAt).getTime() + 2 * 60 * 60 * 1000)),
      startAt,
      durationHours: 2,
      peopleNeeded: 1,
      payPerDay: 1500,
      farmerId,
      workerIds,
    },
  });
  requestIds.push(request.id);
  assert.equal(request.tractorServiceMode, tractorServiceMode);
  return request;
}

async function cleanup() {
  if (!requestIds.length && !userIds.length) return;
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
  const farmerId = await login(testPhone('1'));
  const firstDriverId = await login(testPhone('2'));
  const secondDriverId = await login(testPhone('3'));
  const labourWorkerId = await login(testPhone('4'));
  const farmId = `tractor-test-farm-${runId}`;

  await call(`/users/${farmerId}`, {
    method: 'PATCH',
    body: {
      roles: ['farmer'],
      firstName: 'API_TEST_FARMER',
      lastName: 'Tractor',
      onboardingComplete: true,
      preferredLanguage: 'en',
      homeAddress: 'API test farm',
      farms: [{
        id: farmId,
        name: 'API Test Tractor Farm',
        acres: 2,
        crop: 'Maize',
        address: 'API test farm',
        mapLink: null,
        latitude: 0,
        longitude: 0,
      }],
    },
  });

  for (const [id, firstName, longitude] of [
    [firstDriverId, 'API_TEST_TRACTOR_ONE', 0.01],
    [secondDriverId, 'API_TEST_TRACTOR_TWO', 0.02],
  ]) {
    await call(`/users/${id}`, {
      method: 'PATCH',
      body: {
        roles: ['labour'],
        firstName,
        lastName: 'Driver',
        onboardingComplete: true,
        homeAddress: 'API test tractor base',
        homeLatitude: 0,
        homeLongitude: longitude,
        tractorServiceMode: 'tractor_driver',
        tractorOnline: false,
        tractorOnlineStartTime: '00:00',
        tractorOnlineEndTime: '23:59',
        tractorAvailableDates: [],
        tractorRateType: 'hour',
        tractorRate: 700,
        tractorTravelRadius: 20,
      },
    });
  }

  const date = farmDate();
  const offerDate = farmDate(1);
  const labourDate = farmDate(1);
  await call(`/users/${labourWorkerId}`, {
    method: 'PATCH',
    body: {
      roles: ['labour'],
      firstName: 'API_TEST_LABOUR',
      lastName: 'Worker',
      onboardingComplete: true,
      labourSkills: ['Seed sowing'],
      labourArea: 'API test farm',
      labourDailyRate: 500,
      labourAvailableDates: [labourDate],
    },
  });
  await call(`/users/${labourWorkerId}`, {
    method: 'PATCH',
    body: { tractorOnline: true },
    expected: 400,
  });
  // Use a future-date search so the suite is deterministic at every clock
  // time. Live searches intentionally reject a job that would cross midnight.
  const tractorSearch = `/workers?from=${offerDate}&to=${offerDate}&latitude=0&longitude=0&maxDistanceKm=20&serviceType=tractor&tractorMode=with_tractor&durationHours=2`;
  const offlineSearch = await call(tractorSearch);
  assert.ok(!offlineSearch.workers.some((worker) => worker.id === firstDriverId || worker.id === secondDriverId));
  await call(`/users/${firstDriverId}`, { method: 'PATCH', body: { tractorOnline: true } });
  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { tractorOnline: true } });
  await call(`/users/${firstDriverId}`, {
    method: 'PATCH',
    body: { tractorServiceMode: null },
    expected: 400,
  });
  await call(`/users/${firstDriverId}/tractor-location`, { method: 'POST', body: { latitude: 0, longitude: 0.01 } });
  await call(`/users/${secondDriverId}/tractor-location`, { method: 'POST', body: { latitude: 0, longitude: 0.02 } });
  await call(`/users/${firstDriverId}`, { method: 'PATCH', body: { tractorAvailableDates: [offerDate] } });
  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { tractorAvailableDates: [offerDate] } });
  const onlineSearch = await call(tractorSearch);
  assert.ok(onlineSearch.workers.some((worker) => worker.id === firstDriverId && worker.available));
  assert.ok(onlineSearch.workers.some((worker) => worker.id === secondDriverId && worker.available));
  assert.equal(onlineSearch.workers.find((worker) => worker.id === firstDriverId).area, 'Nearby area');
  pass('scheduled tractor search includes nearby available drivers');

  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { labourLatitude: 0, labourLongitude: 0.3 } });
  const farmerRadiusFilteredSearch = await call(tractorSearch);
  assert.ok(!farmerRadiusFilteredSearch.workers.some((worker) => worker.id === secondDriverId));
  assert.ok(farmerRadiusFilteredSearch.distanceExclusions.farmerRadius >= 1);
  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { labourLatitude: 0, labourLongitude: 0.02 } });
  pass('tractor search reports drivers beyond the farmer search radius by driving distance');

  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { tractorTravelRadius: 1 } });
  const radiusFilteredSearch = await call(tractorSearch);
  assert.ok(!radiusFilteredSearch.workers.some((worker) => worker.id === secondDriverId));
  assert.ok(radiusFilteredSearch.distanceExclusions.driverTravelRadius >= 1);
  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { tractorTravelRadius: 20 } });
  pass('tractor search reports nearby drivers excluded by their own travel radius');

  const startAt = new Date(`${offerDate}T08:00:00+05:30`).toISOString();
  await assert.rejects(() => createTractorOffer({ farmerId, farmId, workerIds: [firstDriverId], startAt, date: offerDate, title: 'Mismatched mode', tractorServiceMode: 'driver_only' }), /got 400/);
  await assert.rejects(() => createTractorOffer({ farmerId, farmId, workerIds: [firstDriverId], startAt, date: offerDate, title: 'Missing mode', tractorServiceMode: null }), /got 400/);
  const offer = await createTractorOffer({
    farmerId,
    farmId,
    workerIds: [firstDriverId, secondDriverId],
    startAt,
    date: offerDate,
    title: 'API test tractor offer',
  });
  assert.equal(offer.serviceType, 'tractor');
  assert.equal(offer.durationHours, 2);
  assert.equal(offer.payPerDay, 1500);
  const publicRequests = await call('/requests?status=open');
  const publicOffer = publicRequests.find((request) => request.id === offer.id);
  assert.equal(publicOffer.area, 'Area only');
  assert.equal(publicOffer.farmLocationId, null);
  assert.deepEqual(publicOffer.workerIds, []);
  const driverRequests = await call(`/requests/worker/${firstDriverId}?bucket=new`);
  const driverOffer = driverRequests.find((item) => item.request.id === offer.id);
  assert.ok(driverOffer);
  assert.equal(driverOffer.request.durationHours, 2);
  assert.equal(driverOffer.request.payPerDay, 1500);
  assert.equal(driverOffer.request.tractorServiceMode, 'tractor_driver');
  assert.equal(driverOffer.request.area, 'Area only');
  const queuedDriverRequests = await call(`/requests/worker/${secondDriverId}?bucket=new`);
  assert.ok(!queuedDriverRequests.some((item) => item.request.id === offer.id));
  pass('tractor request hides exact farm details and queues backup drivers');
  await call(`/users/${firstDriverId}`, { method: 'PATCH', body: { tractorOnline: false } });
  await call(`/users/${firstDriverId}`, { method: 'PATCH', body: { tractorServiceMode: 'driver_only' } });
  await call(`/users/${firstDriverId}`, { method: 'PATCH', body: { tractorOnline: true } });
  const driverOnlyOffer = await createTractorOffer({ farmerId, farmId, workerIds: [firstDriverId], startAt, date: offerDate, title: 'Driver only test', tractorServiceMode: 'driver_only' });
  const driverOnlyInbox = await call(`/requests/worker/${firstDriverId}?bucket=new`);
  assert.equal(driverOnlyInbox.find((item) => item.request.id === driverOnlyOffer.id).request.tractorServiceMode, 'driver_only');
  await call(`/requests/${driverOnlyOffer.id}/respond`, { method: 'POST', body: { workerId: firstDriverId, status: 'declined', declineReason: 'too_far' } });
  await call(`/requests/${offer.id}/respond`, { method: 'POST', body: { workerId: firstDriverId, status: 'accepted' }, expected: 400 });
  await call(`/users/${firstDriverId}`, { method: 'PATCH', body: { tractorOnline: false } });
  await call(`/users/${firstDriverId}`, { method: 'PATCH', body: { tractorServiceMode: 'tractor_driver' } });
  await call(`/users/${firstDriverId}`, { method: 'PATCH', body: { tractorOnline: true } });
  const modeChangedOffer = await createTractorOffer({ farmerId, farmId, workerIds: [firstDriverId, secondDriverId], startAt, date: offerDate, title: 'Queued mode change', tractorServiceMode: 'tractor_driver' });
  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { tractorOnline: false } });
  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { tractorServiceMode: 'driver_only' } });
  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { tractorOnline: true } });
  await call(`/requests/${modeChangedOffer.id}/respond`, { method: 'POST', body: { workerId: firstDriverId, status: 'declined', declineReason: 'too_far' } });
  const skippedRequests = await call(`/requests/worker/${secondDriverId}?bucket=new`);
  assert.ok(!skippedRequests.some((item) => item.request.id === modeChangedOffer.id));
  const expiredRequests = await call('/requests?status=expired');
  assert.ok(expiredRequests.some((item) => item.id === modeChangedOffer.id));
  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { tractorOnline: false } });
  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { tractorServiceMode: 'tractor_driver' } });
  await call(`/users/${secondDriverId}`, { method: 'PATCH', body: { tractorOnline: true } });
  pass('queued drivers with a changed service are skipped');
  
  await call(`/requests/${offer.id}/respond`, {
    method: 'POST',
    body: { workerId: firstDriverId, status: 'declined', declineReason: 'too_far' },
  });
  const firstDriverHistory = await call(`/requests/worker/${firstDriverId}?bucket=past`);
  const declinedTractorOffer = firstDriverHistory.find((item) => item.request.id === offer.id);
  assert.equal(declinedTractorOffer.request.area, 'Area only');
  assert.equal(declinedTractorOffer.distanceKm, null);
  const promotedRequests = await call(`/requests/worker/${secondDriverId}?bucket=new`);
  assert.ok(promotedRequests.some((item) => item.request.id === offer.id && item.responseStatus === 'pending'));
  await call(`/requests/${offer.id}/respond`, {
    method: 'POST',
    body: { workerId: secondDriverId, status: 'accepted' },
  });
  await call(`/requests/${offer.id}/respond`, {
    method: 'POST',
    body: { workerId: firstDriverId, status: 'accepted' },
    expected: 400,
  });
  const farmerBookings = await call(`/requests/bookings/${farmerId}?role=farmer&bucket=upcoming`);
  assert.ok(farmerBookings.some((item) =>
    item.request.id === offer.id && item.request.serviceType === 'tractor' && item.request.payPerDay === 1500));
  pass('the next queued driver is promoted after a decline and only one can accept');

  const bookingDetails = await call(`/requests/bookings/${offer.id}/${secondDriverId}?userId=${farmerId}`);
  assert.equal(bookingDetails.tractorLiveLocation.trackingActive, false);
  assert.equal(bookingDetails.tractorLiveLocation.driverLocation, null);
  assert.equal(bookingDetails.tractorLiveLocation.farmLocation.latitude, 0);
  assert.ok(new Date(bookingDetails.request.startAt).getTime() > new Date(bookingDetails.booking.confirmedAt).getTime());
  assert.equal(bookingDetails.booking.tractorProgress, 'accepted');
  const driverBookingDetails = await call(`/requests/bookings/${offer.id}/${secondDriverId}?userId=${secondDriverId}`);
  assert.equal(driverBookingDetails.tractorLiveLocation.farmLocation.longitude, 0);
  // The offer is scheduled for tomorrow so discovery is deterministic. Move
  // it to the booking date before testing live progress transitions.
  const progressClient = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'farmhands',
    password: process.env.DB_PASSWORD || 'farmhands',
    database: process.env.DB_DATABASE || 'farmhands',
  });
  await progressClient.connect();
  await progressClient.query('UPDATE "labour_requests" SET "startAt" = NOW() WHERE "id" = $1', [offer.id]);
  await progressClient.end();
  await call(`/requests/bookings/${offer.id}/${secondDriverId}?userId=${labourWorkerId}`, { expected: 403, actorId: labourWorkerId });
  const hiddenProfile = await call(`/users/${firstDriverId}`);
  assert.equal(Object.hasOwn(hiddenProfile, 'tractorCurrentLatitude'), false);
  await call(`/requests/bookings/${offer.id}/${secondDriverId}/progress`, {
    method: 'POST',
    body: { userId: labourWorkerId, progress: 'on_the_way' },
    expected: 403,
    actorId: labourWorkerId,
  });
  await call(`/requests/bookings/${offer.id}/${secondDriverId}/progress`, {
    method: 'POST',
    body: { userId: secondDriverId, progress: 'arrived' },
    expected: 400,
  });
  await call(`/requests/bookings/${offer.id}/${secondDriverId}/progress`, {
    method: 'POST',
    body: { userId: secondDriverId, progress: 'on_the_way' },
  });
  const liveBookingDetails = await call(`/requests/bookings/${offer.id}/${secondDriverId}?userId=${farmerId}`);
  assert.equal(liveBookingDetails.tractorLiveLocation.trackingActive, true);
  assert.equal(liveBookingDetails.tractorLiveLocation.driverLocation.longitude, 0.02);
  pass('accepted parties receive exact pins and progress changes enforce party and stage order');

  const busyAwareSearch = await call(tractorSearch);
  assert.ok(!busyAwareSearch.workers.find((worker) => worker.id === secondDriverId)?.available);
  assert.ok(busyAwareSearch.workers.find((worker) => worker.id === firstDriverId)?.available);
  pass('tractor search excludes drivers with overlapping booked hours');

  const conflictBlocker = await createTractorOffer({
    farmerId,
    farmId,
    workerIds: [secondDriverId],
    startAt,
    date: offerDate,
    title: 'API test overlap blocker',
  });
  await call(`/requests/${conflictBlocker.id}/respond`, {
    method: 'POST',
    body: { workerId: secondDriverId, status: 'accepted' },
  });

  await call('/requests', {
    method: 'POST',
    body: {
      serviceType: 'tractor',
      tractorServiceMode: 'tractor_driver',
      title: 'API test overlapping offer',
      workType: 'Ploughing',
      crop: 'Tractor work',
      farmLocationId: farmId,
      area: 'API test farm',
      startDate: offerDate,
      endDate: farmDateAt(new Date(new Date(startAt).getTime() + 2 * 60 * 60 * 1000)),
      startAt,
      durationHours: 2,
      peopleNeeded: 1,
      payPerDay: 1500,
      farmerId,
      workerIds: [secondDriverId],
    },
    expected: 400,
  });
  await call('/requests', {
    method: 'POST',
    body: {
      serviceType: 'tractor',
      tractorServiceMode: 'tractor_driver',
      title: 'API test future start',
      workType: 'Ploughing',
      crop: 'Tractor work',
      farmLocationId: farmId,
      area: 'API test farm',
      startDate: offerDate,
      endDate: labourDate,
      startAt: new Date(`${offerDate}T09:00:00+05:30`).toISOString(),
      durationHours: 2,
      peopleNeeded: 1,
      payPerDay: 1500,
      farmerId,
      workerIds: [secondDriverId],
    },
    expected: 400,
  });
  pass('tractor bookings reject overlapping hours and future start times');

  for (const progress of ['arrived', 'working', 'done']) {
    await call(`/requests/bookings/${offer.id}/${secondDriverId}/progress`, {
      method: 'POST',
      body: { userId: secondDriverId, progress },
    });
  }
  const completedDetails = await call(`/requests/bookings/${offer.id}/${secondDriverId}?userId=${farmerId}`);
  assert.equal(completedDetails.booking.status, 'completed');
  assert.equal(completedDetails.booking.tractorProgress, 'done');
  pass('driver progress moves through each stage and completes the tractor booking');

  const cancellationStartAt = startAt;
  const cancellationOffer = await createTractorOffer({
    farmerId,
    farmId,
    workerIds: [firstDriverId],
    startAt: cancellationStartAt,
    date: offerDate,
    title: 'API test tractor cancellation',
  });
  await call(`/requests/${cancellationOffer.id}/respond`, {
    method: 'POST',
    body: { workerId: firstDriverId, status: 'accepted' },
  });
  await call(`/requests/bookings/${cancellationOffer.id}/${firstDriverId}/cancel`, {
    method: 'POST',
    body: { userId: farmerId, reason: 'field_not_ready' },
  });
  const cancelledBookings = await call(`/requests/bookings/${farmerId}?role=farmer&bucket=past`);
  const cancelledBooking = cancelledBookings.find((item) => item.request.id === cancellationOffer.id);
  assert.equal(cancelledBooking.booking.status, 'cancelled');
  assert.equal(cancelledBooking.booking.cancellationReason, 'field_not_ready');
  pass('tractor-specific cancellation reasons are persisted');

  const offlineOfferStartAt = startAt;
  const offlineOffer = await createTractorOffer({
    farmerId,
    farmId,
    workerIds: [firstDriverId],
    startAt: offlineOfferStartAt,
    date: offerDate,
    title: 'API test offline acceptance',
  });
  await call(`/users/${firstDriverId}`, { method: 'PATCH', body: { tractorOnline: false, tractorAvailableDates: [] } });
  await call(`/requests/${offlineOffer.id}/respond`, {
    method: 'POST',
    body: { workerId: firstDriverId, status: 'accepted' },
    expected: 400,
  });
  const refreshedSearch = await call(tractorSearch);
  assert.ok(!refreshedSearch.workers.some((worker) => worker.id === firstDriverId));
  pass('offline drivers cannot accept tractor offers and are removed from search');
  await call(`/users/${firstDriverId}`, { method: 'PATCH', body: { tractorOnline: true, tractorAvailableDates: [offerDate] } });

  const scheduleOffer = await createTractorOffer({
    farmerId,
    farmId,
    workerIds: [firstDriverId],
    startAt,
    date: offerDate,
    title: 'API test changed schedule',
  });
  await call(`/users/${firstDriverId}`, {
    method: 'PATCH',
    body: { tractorOnlineStartTime: '00:00', tractorOnlineEndTime: '00:01' },
  });
  await call(`/requests/${scheduleOffer.id}/respond`, {
    method: 'POST',
    body: { workerId: firstDriverId, status: 'accepted' },
    expected: 400,
  });
  pass('drivers cannot accept offers outside their current online hours');

  await call(`/users/${firstDriverId}`, {
    method: 'PATCH',
    body: { tractorOnlineStartTime: '06:00', tractorOnlineEndTime: '18:00' },
  });

  const labourRequest = await call('/requests', {
    method: 'POST',
    body: {
      title: 'API test labour request',
      workType: 'Seed sowing',
      crop: 'Maize',
      farmLocationId: farmId,
      area: 'API test farm',
      startDate: labourDate,
      endDate: labourDate,
      peopleNeeded: 1,
      payPerDay: 500,
      farmerId,
      workerIds: [labourWorkerId],
    },
  });
  requestIds.push(labourRequest.id);
  assert.equal(labourRequest.serviceType, 'labour');
  await call(`/requests/${labourRequest.id}/respond`, {
    method: 'POST',
    body: { workerId: labourWorkerId, status: 'accepted' },
  });
  pass('labour booking acceptance keeps its date-based flow');

  const autoCompleteOffer = await createTractorOffer({
    farmerId,
    farmId,
    workerIds: [firstDriverId],
    startAt,
    date: offerDate,
    title: 'API test automatic completion',
  });
  await call(`/requests/${autoCompleteOffer.id}/respond`, {
    method: 'POST',
    body: { workerId: firstDriverId, status: 'accepted' },
  });
  const dbClient = new Client({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME || 'farmhands',
    password: process.env.DB_PASSWORD || 'farmhands',
    database: process.env.DB_DATABASE || 'farmhands',
  });
  await dbClient.connect();
  try {
    await dbClient.query(
      `UPDATE "labour_requests" SET "startAt" = NOW() - INTERVAL '3 hours' WHERE "id" = $1`,
      [autoCompleteOffer.id],
    );
  } finally {
    await dbClient.end();
  }
  const automaticallyCompletedBookings = await call(`/requests/bookings/${farmerId}?role=farmer&bucket=past`);
  const automaticallyCompleted = automaticallyCompletedBookings.find((item) => item.request.id === autoCompleteOffer.id);
  assert.equal(automaticallyCompleted.booking.status, 'completed');
  assert.equal(automaticallyCompleted.booking.tractorProgress, 'done');
  const expiredTrackingDetails = await call(
    `/requests/bookings/${autoCompleteOffer.id}/${firstDriverId}?userId=${farmerId}`,
  );
  assert.equal(expiredTrackingDetails.tractorLiveLocation.trackingActive, false);
  assert.equal(expiredTrackingDetails.tractorLiveLocation.driverLocation, null);
  assert.equal(expiredTrackingDetails.tractorLiveLocation.farmLocation, null);
  pass('tractor bookings automatically complete when their booked hours end');

  const repeatSource = await createTractorOffer({
    farmerId,
    farmId,
    workerIds: [firstDriverId],
    startAt,
    date: offerDate,
    title: 'API test repeat tractor request',
  });
  await call(`/requests/${repeatSource.id}/cancel`, {
    method: 'POST',
    body: { userId: farmerId, reason: 'plans_changed' },
  });
  const repeatedTractorRequest = await call(`/requests/${repeatSource.id}/repeat`, {
    method: 'POST',
    body: { farmerId, workerId: firstDriverId },
  });
  requestIds.push(repeatedTractorRequest.id);
  assert.equal(repeatedTractorRequest.serviceType, 'tractor');
  assert.equal(repeatedTractorRequest.tractorServiceMode, repeatSource.tractorServiceMode);
  assert.equal(repeatedTractorRequest.durationHours, repeatSource.durationHours);
  assert.equal(repeatedTractorRequest.startDate, farmDate(1));
  pass('repeating a tractor request preserves tractor fields and schedules the next morning');

  console.log(`\nTractor offer flow test passed: ${checks} checks.`);
}

run()
  .catch((error) => {
    console.error(`\nTractor offer flow test failed after ${checks} checks: ${error.stack || error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await cleanup();
      console.log('Temporary tractor test accounts and records cleaned up.');
    } catch (error) {
      console.error(`Tractor test cleanup failed: ${error.stack || error.message}`);
      process.exitCode = 1;
    }
  });
