// Opt-in integration check. Point only at a disposable local Farmhands database.
const assert = require('node:assert/strict');
const { randomInt, randomUUID } = require('node:crypto');

const base = process.env.SPRAY_TEST_API_URL || 'http://127.0.0.1:3105/api';
if (process.env.SPRAY_TEST_ALLOW_WRITES !== '1' || !/^http:\/\/(127\.0\.0\.1|localhost):\d+\/api$/.test(base)) {
  throw new Error('Use a disposable local API and set SPRAY_TEST_ALLOW_WRITES=1.');
}

async function call(path, { token, method = 'GET', body, key, expected = 200 } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await response.text();
  assert.ok((Array.isArray(expected) ? expected : [expected]).includes(response.status), `${method} ${path}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function account(role) {
  const phone = '9' + String(randomInt(100000000, 1000000000));
  const session = await call('/auth/verify-otp', { method: 'POST', body: { phone, otp: '123456' }, expected: 201 });
  await call(`/users/${session.user.id}`, {
    token: session.token, method: 'PATCH', key: randomUUID(),
    body: { firstName: `Test ${role}`, lastName: 'Integration', roles: [role], onboardingComplete: true,
      homeAddress: 'Akloor, Telangana, India', homeLatitude: 18.7, homeLongitude: 78.4 },
  });
  return { id: session.user.id, token: session.token };
}

async function main() {
  const operator = await account('sprayer');
  const farmer = await account('farmer');
  const other = await account('farmer');
  await call('/spray/operator-profile', { token: operator.token, method: 'PUT', key: randomUUID(),
    body: { area: 'Akloor', serviceRadiusKm: 20, ratePerAcre: 500, equipment: 'Drone sprayer', available: true } });
  const date = new Date(Date.now() + 86400000 + 19800000).toISOString().slice(0, 10);
  const list = await call(`/spray/operators?latitude=18.7&longitude=78.4&radiusKm=20&date=${date}`, { token: farmer.token });
  assert.ok(list.operators.some((entry) => entry.id === operator.id), 'nearby operator is discoverable');
  const distant = await call(`/spray/operators?latitude=12&longitude=77&radiusKm=20&date=${date}`, { token: farmer.token });
  assert.ok(!distant.operators.some((entry) => entry.id === operator.id), 'outside radius is excluded');
  const { slots } = await call(`/spray/operators/${operator.id}/slots?date=${date}`, { token: farmer.token });
  const slot = slots.find((entry) => entry.available);
  assert.ok(slot, 'a future slot is available');
  const input = { operatorId: operator.id, slotId: slot.id, areaAcres: 3, crop: 'Paddy',
    location: { address: 'Akloor field', latitude: 18.7, longitude: 78.4 } };
  const key = randomUUID();
  const booking = await call('/spray/bookings', { token: farmer.token, method: 'POST', body: input, key, expected: 201 });
  assert.equal(booking.status, 'pending');
  const replay = await call('/spray/bookings', { token: farmer.token, method: 'POST', body: input, key, expected: 201 });
  assert.equal(replay.id, booking.id, 'retry returns the same booking');
  await call('/spray/bookings', { token: farmer.token, method: 'POST', body: { ...input, crop: 'Cotton' }, key, expected: 409 });
  await call('/spray/bookings', { token: other.token, method: 'POST', body: input, key: randomUUID(), expected: 409 });
  await call(`/spray/bookings/${booking.id}/respond`, { token: farmer.token, method: 'POST', body: { status: 'accepted' }, expected: 403 });
  const accepted = await call(`/spray/bookings/${booking.id}/respond`, { token: operator.token, method: 'POST', body: { status: 'accepted' }, expected: 201 });
  assert.equal(accepted.status, 'confirmed');
  await call(`/spray/bookings/${booking.id}/cancel`, { token: other.token, method: 'POST', expected: 403 });
  await call(`/spray/bookings/${booking.id}/cancel`, { token: farmer.token, method: 'POST', key: randomUUID(), expected: 201 });
  const home = await call('/spray/operator-home', { token: operator.token });
  assert.ok(home.bookings.some((entry) => entry.id === booking.id && entry.status === 'cancelled'));
  const raceSlot = slots.filter((entry) => entry.available)[1];
  assert.ok(raceSlot);
  const raceInput = { ...input, slotId: raceSlot.id };
  const race = await Promise.all([farmer, other].map((user) => call('/spray/bookings', {
    token: user.token, method: 'POST', body: raceInput, key: randomUUID(), expected: [201, 409],
  })));
  assert.equal(race.filter((entry) => entry.id).length, 1, 'only one concurrent request holds the slot');
  const winner = race.find((entry) => entry.id);
  const declined = await call(`/spray/bookings/${winner.id}/respond`, {
    token: operator.token, method: 'POST', body: { status: 'declined' }, expected: 201,
  });
  assert.equal(declined.status, 'declined');
  const afterDecline = await call(`/spray/operators/${operator.id}/slots?date=${date}`, { token: farmer.token });
  assert.ok(afterDecline.slots.some((entry) => entry.id === raceSlot.id && entry.available), 'decline releases the slot');
  console.log('Live spray integration checks passed.');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
