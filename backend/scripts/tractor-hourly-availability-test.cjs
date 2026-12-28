// Run only through run-isolated-availability-test.cjs tractor.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const base = process.env.FARMHANDS_API_URL;
assert.ok(base && ['127.0.0.1', 'localhost'].includes(new URL(base).hostname));
assert.match(process.env.DB_DATABASE || '', /^farmhands_availability_test_[a-f0-9]{32}$/);
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' })
  .format(new Date(Date.now() + 2 * 86400000));
const location = { address: 'Akloor, Telangana, India', latitude: 17.45, longitude: 78.38 };
async function call(path, token, method = 'GET', body) {
  const response = await fetch(base + path, {
    method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  assert.ok(response.ok, method + ' ' + path + ': ' + response.status + ' ' + JSON.stringify(data));
  return data;
}
async function account(phone, role) {
  const { user, token } = await call('/auth/verify-otp', null, 'POST', { phone, otp: 'test-code' });
  await call('/users/' + user.id, token, 'PATCH', {
    roles: [role], firstName: role === 'farmer' ? 'TestFarmer' : 'TestDriver', lastName: 'Hourly',
    onboardingComplete: true, homeAddress: location.address,
    homeLatitude: location.latitude, homeLongitude: location.longitude,
    ...(role === 'labour' ? {
      tractorServiceMode: 'tractor_driver', tractorOnline: false,
      tractorOnlineStartTime: '06:00', tractorOnlineEndTime: '18:00',
      tractorAvailableDates: [day], tractorTravelBufferMinutes: 30,
      tractorTravelRadius: 20, tractorRateType: 'hour', tractorRate: 700,
      labourLatitude: location.latitude, labourLongitude: location.longitude, labourArea: location.address,
    } : {}),
  });
  return { id: user.id, token };
}
async function run() {
  const farmer = await account('9000000101', 'farmer');
  const driver = await account('9000000102', 'labour');
  const search = async (time, hours = 2) => {
    const params = new URLSearchParams({ from: day, to: day, farmerId: farmer.id,
      serviceType: 'tractor', tractorMode: 'with_tractor', durationHours: String(hours),
      latitude: String(location.latitude), longitude: String(location.longitude), maxDistanceKm: '20' });
    if (time) params.set('startAt', new Date(day + 'T' + time + ':00+05:30').toISOString());
    const result = await call('/workers?' + params, farmer.token);
    return result.workers.some((worker) => worker.id === driver.id && worker.available);
  };
  assert.equal(await search('08:00'), true);
  const offerBody = (time) => ({
    serviceType: 'tractor', tractorServiceMode: 'tractor_driver', title: 'Hourly test',
    workType: 'Ploughing', crop: 'Paddy', farmLocation: location, area: location.address,
    startDate: day, endDate: day, startAt: new Date(day + 'T' + time + ':00+05:30').toISOString(),
    durationHours: 2, peopleNeeded: 1, payPerDay: 1400, farmerId: farmer.id, workerIds: [driver.id],
  });
  const offer = await call('/requests', farmer.token, 'POST', offerBody('08:00'));
  const competing = await call('/requests', farmer.token, 'POST', offerBody('09:00'));
  await call('/requests/' + offer.id + '/respond', driver.token, 'POST', { workerId: driver.id, status: 'accepted' });
  const calendar = await call('/workers/tractor-availability/' + driver.id + '?date=' + day + '&durationHours=2', farmer.token);
  const discoveryParams = new URLSearchParams({ serviceType: 'tractor', date: day, durationHours: '2',
    tractorMode: 'with_tractor', latitude: String(location.latitude), longitude: String(location.longitude), maxDistanceKm: '20' });
  const discovery = await call('/workers?' + discoveryParams, farmer.token);
  const discoveredDriver = discovery.workers.find((worker) => worker.id === driver.id);
  const iso = (time) => new Date(day + 'T' + time + ':00+05:30').toISOString();
  assert.deepEqual(discoveredDriver?.nextFreeSlot, { startAt: iso('10:30'), endAt: iso('12:30') });
  assert.deepEqual(discoveredDriver.availableIntervals, [{ startAt: iso('10:30'), endAt: iso('18:00') }]);
  assert.deepEqual(calendar.nextFreeSlot, discoveredDriver.nextFreeSlot);
  assert.deepEqual(calendar.availableIntervals, discoveredDriver.availableIntervals);
  discoveryParams.set('tractorMode', 'driver_only');
  assert.ok(!(await call('/workers?' + discoveryParams, farmer.token)).workers.some((worker) => worker.id === driver.id));
  discoveryParams.set('tractorMode', 'with_tractor');
  discoveryParams.set('latitude', '18.45');
  assert.ok(!(await call('/workers?' + discoveryParams, farmer.token)).workers.some((worker) => worker.id === driver.id));
  const slot = (time) => calendar.slots.find((item) => item.time === time)?.status;
  assert.equal(slot('08:00'), 'booked');
  assert.equal(slot('10:00'), 'travel');
  assert.equal(slot('10:30'), 'available');
  assert.ok(calendar.slots.every((item) => Object.keys(item).every((key) => ['time', 'status'].includes(key))));
  await assert.rejects(() => call('/requests/' + competing.id + '/respond', driver.token, 'POST',
    { workerId: driver.id, status: 'accepted' }), /overlaps|already responded|no longer|closed|filled/);
  await assert.rejects(() => call('/requests', farmer.token, 'POST', offerBody('09:00')), /confirmed booking/);
  assert.equal(await search('08:00'), false, 'Booked hours must be unavailable');
  assert.equal(await search('09:00'), false, 'Overlapping hours must be unavailable');
  assert.equal(await search('10:15'), false, 'Travel buffer must be respected');
  assert.equal(await search('10:30'), true, 'A later non-overlapping slot must remain available');
  assert.equal(await search(null), true, 'Date-only discovery must show a driver with a free slot');
  assert.equal(await search('17:00'), false, 'Job must fit inside working hours');
  const later = await call('/requests', farmer.token, 'POST', offerBody('10:30'));
  await call('/requests/' + later.id + '/respond', driver.token, 'POST', { workerId: driver.id, status: 'accepted' });
  assert.equal(await search('12:00'), false, 'Second booking must also be protected');
  assert.equal(await search('13:00'), true);
  const manualBody = { farmerName: 'Phone farmer', startAt: new Date(day + 'T14:00:00+05:30').toISOString(), durationHours: 2 };
  const manualPath = '/users/' + driver.id + '/tractor-manual-blocks';
  await assert.rejects(() => call(manualPath, farmer.token, 'POST', manualBody), /403/);
  await assert.rejects(() => call(manualPath, driver.token, 'POST', { ...manualBody, durationHours: 25 }), /400/);
  const concurrentBlocks = await Promise.allSettled([
    call(manualPath, driver.token, 'POST', manualBody),
    call(manualPath, driver.token, 'POST', manualBody),
  ]);
  assert.equal(concurrentBlocks.filter((result) => result.status === 'fulfilled').length, 1);
  const blocks = concurrentBlocks.find((result) => result.status === 'fulfilled').value;
  const manual = blocks.find((block) => block.farmerName === 'Phone farmer');
  assert.ok(manual);
  const blockedCalendar = await call('/workers/tractor-availability/' + driver.id + '?date=' + day + '&durationHours=1', farmer.token);
  assert.equal(blockedCalendar.slots.find((slot) => slot.time === '14:00')?.status, 'booked');
  assert.equal(blockedCalendar.slots.find((slot) => slot.time === '16:00')?.status, 'travel');
  assert.equal(await search('14:00'), false, 'Phone bookings must be hidden from farmer search');
  await assert.rejects(() => call('/requests', farmer.token, 'POST', offerBody('14:00')), /manually booked/);
  await assert.rejects(() => call(manualPath, driver.token, 'POST', { ...manualBody,
    startAt: new Date(day + 'T08:00:00+05:30').toISOString() }), /confirmed booking/);
  await call(manualPath + '/' + manual.id, driver.token, 'DELETE');
  assert.equal(await search('14:00'), true, 'Released time should be searchable again');
  const pendingOffer = await call('/requests', farmer.token, 'POST', offerBody('14:00'));
  const held = await call(manualPath, driver.token, 'POST', manualBody);
  await assert.rejects(() => call('/requests/' + pendingOffer.id + '/respond', driver.token, 'POST',
    { workerId: driver.id, status: 'accepted' }), /already booked outside the app/);
  await assert.rejects(() => call(manualPath + '/' + held[0].id, farmer.token, 'DELETE'), /403/);
  const savedProfile = await call('/users/' + driver.id, driver.token);
  assert.ok(savedProfile.tractorManualBlocks.some((block) => block.id === held[0].id));
  await call(manualPath + '/' + held[0].id, driver.token, 'DELETE');
  console.log('PASS phone reservations, authorization, concurrency, travel buffers and release');
  const nextDay = (value) => new Date(new Date(value + 'T00:00:00Z').getTime() + 86400000).toISOString().slice(0, 10);
  const fullDay = nextDay(day);
  await call('/users/' + driver.id, driver.token, 'PATCH', {
    tractorOnlineStartTime: '00:00', tractorOnlineEndTime: '24:00', tractorAvailableDates: [day, fullDay],
  });
  const fullDayCalendar = await call('/workers/tractor-availability/' + driver.id
    + '?date=' + fullDay + '&durationHours=24', farmer.token);
  assert.equal(fullDayCalendar.slots.find((item) => item.time === '08:00')?.status, 'available');
  const overnight = await call('/requests', farmer.token, 'POST', {
    ...offerBody('08:00'), startDate: fullDay, endDate: nextDay(fullDay),
    startAt: new Date(fullDay + 'T08:00:00+05:30').toISOString(), durationHours: 24,
  });
  await call('/requests/' + overnight.id + '/respond', driver.token, 'POST', { workerId: driver.id, status: 'accepted' });
  const afterMidnight = await call('/workers/tractor-availability/' + driver.id
    + '?date=' + nextDay(fullDay) + '&durationHours=1', farmer.token);
  assert.equal(afterMidnight.slots.find((item) => item.time === '07:00')?.status, 'booked');
  console.log('PASS 24-hour booking across midnight and next-day conflict protection');
  await call('/users/' + driver.id, driver.token, 'PATCH', {
    tractorOnlineStartTime: '06:00', tractorOnlineEndTime: '18:00',
  });
  await call('/users/' + driver.id + '/tractor-location', driver.token, 'POST', {
    latitude: location.latitude, longitude: location.longitude,
  });
  await call('/users/' + driver.id, driver.token, 'PATCH', { tractorOnline: true });
  const now = new Date();
  const dateInIndia = (date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
  const live = await call('/requests', farmer.token, 'POST', {
    ...offerBody('08:00'), startDate: dateInIndia(now),
    endDate: dateInIndia(new Date(now.getTime() + 24 * 3600000)),
    startAt: now.toISOString(), durationHours: 24,
  });
  await call('/requests/' + live.id + '/respond', driver.token, 'POST', { workerId: driver.id, status: 'accepted' });
  console.log('PASS live 24-hour offer outside custom scheduled hours');
  console.log('PASS tractor hourly overlap, travel buffer, later slots, date-only discovery and working hours');
}
run().catch((error) => { console.error(error.message); process.exitCode = 1; });
