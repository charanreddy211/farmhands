// Run from backend: node --require ts-node/register --test src/spray/spray-booking.service.test.cjs
// In-memory repository doubles exercise the service. PostgreSQL locking and SQL
// execution require a separate database integration run.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { User } = require('../users/user.entity');
const { Booking } = require('../requests/booking.entity');
const { NotificationOutbox } = require('../notifications/notification-outbox.entity');
const { WorkerReview } = require('../workers/worker-review.entity');
const { SprayBooking, SprayOperatorProfile } = require('./spray.entity');
const { SprayService } = require('./spray.service');
const { SaveSprayProfileDto } = require('./spray.dto');
const { plainToInstance } = require('class-transformer');
const { validateSync } = require('class-validator');
const { currentFarmDate } = require('../common/farm-time');

test('spray profile accepts the saved account location without requiring an area input', () => {
  const input = { serviceRadiusKm: 25, ratePerAcre: 500, equipment: 'Drone', available: false };
  assert.deepEqual(validateSync(plainToInstance(SaveSprayProfileDto, input)), []);
  assert.deepEqual(validateSync(plainToInstance(SaveSprayProfileDto, { ...input, area: 'Akloor, Telangana, India' })), []);
  assert.ok(validateSync(plainToInstance(SaveSprayProfileDto, { ...input, area: 'x'.repeat(161) }))
    .some((error) => error.property === 'area'));
});

function fixture() {
  const farmer = { id: randomUUID(), roles: ['farmer'], firstName: 'Test', lastName: 'Farmer' };
  const operator = { id: randomUUID(), roles: ['sprayer'], firstName: 'Test', lastName: 'Operator',
    homeLatitude: 17.45, homeLongitude: 78.38, tractorManualBlocks: [] };
  const other = { id: randomUUID(), roles: ['sprayer'], firstName: 'Other', lastName: 'Operator' };
  const profile = { userId: operator.id, user: operator, area: 'Akloor', serviceRadiusKm: 20,
    ratePerAcre: 700, equipment: 'Drone', available: true };
  const rows = new Map([[User, [farmer, operator, other]], [SprayOperatorProfile, [profile]],
    [SprayBooking, []], [Booking, []], [NotificationOutbox, []], [WorkerReview, []]]);
  const repos = new Map();
  function repository(entity) {
    if (repos.has(entity)) return repos.get(entity);
    const matches = (row, where) => Object.entries(where || {}).every(([key, value]) => row[key] === value);
    const repo = {
      findOneBy: async (where) => rows.get(entity).find((row) => matches(row, where)) ?? null,
      findOne: async ({ where }) => rows.get(entity).find((row) => matches(row, where)) ?? null,
      find: async ({ where } = {}) => rows.get(entity).filter((row) => matches(row, where)),
      create: (value) => ({ ...value }),
      save: async (value) => {
        if (!value.id && entity !== SprayOperatorProfile) value.id = randomUUID();
        if (!rows.get(entity).includes(value)) rows.get(entity).push(value);
        return value;
      },
    };
    repo.createQueryBuilder = () => {
      let criteria = {};
      const query = {
        where: (_sql, params) => { criteria = { ...criteria, ...params }; return query; },
        andWhere: (_sql, params) => { criteria = { ...criteria, ...params }; return query; },
        select: () => query, addSelect: () => query,
        getMany: async () => rows.get(entity).filter((row) => row.operatorId === criteria.id
          && row.status === criteria.status && new Date(row.startAt) < criteria.end
          && new Date(row.endAt) > criteria.start),
        getRawOne: async () => ({ average: null, count: '0' }),
        getMany: async () => rows.get(entity).filter((row) => row.operatorId === criteria.id
          && (row.status === 'confirmed' || (row.status === 'pending' && row.expiresAt > criteria.now))
          && new Date(row.startAt) < criteria.end && new Date(row.endAt) > criteria.start),
        getExists: async () => rows.get(entity).some((row) => row.operatorId === criteria.userId
          && (row.status === 'confirmed' || (row.status === 'pending' && row.expiresAt > criteria.now))
          && new Date(row.startAt) < criteria.end
          && new Date(row.endAt) > criteria.start),
      };
      return query;
    };
    repos.set(entity, repo);
    return repo;
  }
  const manager = { getRepository: repository, query: async () => [] };
  // Serialize the double's transactions to model the service's lock contract.
  let tail = Promise.resolve();
  const db = { manager, transaction: (action) => {
    const result = tail.then(() => action(manager));
    tail = result.catch(() => {});
    return result;
  } };
  const service = new SprayService(db, repository(User), repository(SprayOperatorProfile),
    repository(SprayBooking), repository(WorkerReview));
  const date = currentFarmDate(new Date(Date.now() + 3 * 86400000));
  const slot = (hour) => new Date(date + 'T' + String(hour).padStart(2, '0') + ':00:00+05:30').toISOString();
  const input = { operatorId: operator.id, slotId: slot(8), areaAcres: 2,
    location: { address: 'Akloor', latitude: 17.45, longitude: 78.38 }, crop: 'Paddy' };
  return { service, farmer, operator, other, profile, rows, slot, date, input };
}
const status = (code) => (error) => error.getStatus() === code;

test('only confirmed participants receive each other’s phone in their own booking lists', async () => {
  const { service, farmer, operator, input } = fixture();
  farmer.phone = '9959766060';
  operator.phone = '9959766061';
  const booking = await service.book(farmer.id, 'contact-test', input);
  assert.equal((await service.home(operator.id)).bookings[0].farmerPhone, null);
  assert.equal((await service.farmerBookings(farmer.id)).bookings[0].operatorPhone, null);
  await service.respond(booking.id, operator.id, 'accepted');
  const operatorView = (await service.home(operator.id)).bookings[0];
  const farmerView = (await service.farmerBookings(farmer.id)).bookings[0];
  assert.equal(operatorView.farmerPhone, farmer.phone);
  assert.equal(farmerView.operatorPhone, operator.phone);
  assert.equal(operatorView.operatorPhone, undefined);
  assert.equal(farmerView.farmerPhone, undefined);
});

test('spray location comes from the account, including when an older client sends a different area', async () => {
  const { service, operator } = fixture();
  operator.homeAddress = 'Akloor, Telangana, India';
  const input = { serviceRadiusKm: 25, ratePerAcre: 700, equipment: 'Drone', available: true };
  assert.equal((await service.saveProfile(operator.id, input)).area, operator.homeAddress);
  assert.equal((await service.saveProfile(operator.id, { ...input, area: 'Unrelated village' })).area, operator.homeAddress);
  operator.homeAddress = 'Velpur, Telangana, India';
  assert.equal((await service.getOperator(operator.id)).area, operator.homeAddress);
});

test('booking starts pending, replays the same key, and rejects key reuse with changed input', async () => {
  const { service, farmer, input, rows } = fixture();
  const first = await service.book(farmer.id, 'retry-key', input);
  assert.equal(first.status, 'pending');
  assert.equal(first.ratePerAcre, 700);
  assert.equal((await service.book(farmer.id, 'retry-key', input)).id, first.id);
  await assert.rejects(service.book(farmer.id, 'retry-key', { ...input, areaAcres: 3 }), status(409));
  assert.equal(rows.get(SprayBooking).length, 1);
  assert.equal(rows.get(NotificationOutbox).length, 1);
});

test('only farmers can book and unavailable, out-of-radius and invalid slots are rejected', async () => {
  const { service, farmer, operator, other, profile, input } = fixture();
  await assert.rejects(service.book(other.id, 'role', input), status(403));
  await assert.rejects(service.book(operator.id, 'self', input), status(400));
  await assert.rejects(service.book(farmer.id, '', input), status(400));
  await assert.rejects(service.book(farmer.id, 'radius', { ...input,
    location: { ...input.location, latitude: 19 } }), status(400));
  await assert.rejects(service.book(farmer.id, 'slot', { ...input, slotId: 'invalid' }), status(400));
  profile.available = false;
  await assert.rejects(service.book(farmer.id, 'offline', input), status(409));
});

test('overlapping requests have one winner; adjacent slots remain available', async () => {
  const { service, farmer, operator, input, slot, date, rows } = fixture();
  const results = await Promise.allSettled([
    service.book(farmer.id, 'one', input), service.book(farmer.id, 'two', input),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.find((result) => result.status === 'rejected').reason.getStatus(), 409);
  assert.equal(rows.get(SprayBooking).length, 1);
  const { slots } = await service.getSlots(operator.id, date);
  assert.equal(slots.find((item) => item.id === slot(8)).available, false);
  assert.equal(slots.find((item) => item.id === slot(9)).available, true);
  assert.equal((await service.book(farmer.id, 'adjacent', { ...input, slotId: slot(9) })).status, 'pending');
});

test('short bookings reserve their actual duration and reject overlapping starts', async () => {
  const { service, farmer, operator, input, slot, date } = fixture();
  const start = new Date(slot(8)).getTime();
  const atMinute = (minute) => new Date(start + minute * 60000).toISOString();
  const booking = await service.book(farmer.id, 'short', { ...input, durationMinutes: 25 });
  assert.equal(new Date(booking.endAt).toISOString(), atMinute(25));
  await assert.rejects(service.book(farmer.id, 'overlap', { ...input, slotId: atMinute(15), durationMinutes: 45 }), status(409));
  const { slots } = await service.getSlots(operator.id, date, 45);
  assert.equal(slots.find((item) => item.id === atMinute(15)).available, false);
  assert.equal(slots.find((item) => item.id === atMinute(30)).available, true);
  assert.equal((await service.book(farmer.id, 'after', { ...input, slotId: atMinute(30), durationMinutes: 45 })).status, 'pending');
});

test('other bookings block availability and booking; cancellation is restricted and releases the slot', async () => {
  const { service, farmer, operator, other, input, slot, date } = fixture();
  operator.tractorManualBlocks = [{ startAt: slot(10), durationHours: 1 }];
  assert.equal((await service.getSlots(operator.id, date)).slots.find((item) => item.id === slot(10)).available, false);
  await assert.rejects(service.book(farmer.id, 'busy', { ...input, slotId: slot(10) }), status(409));
  const booking = await service.book(farmer.id, 'book', input);
  await assert.rejects(service.cancel(booking.id, other.id), status(403));
  assert.equal((await service.cancel(booking.id, farmer.id)).status, 'cancelled');
  assert.equal((await service.cancel(booking.id, farmer.id)).status, 'cancelled');
  assert.equal((await service.getSlots(operator.id, date)).slots.find((item) => item.id === slot(8)).available, true);
  assert.equal((await service.book(farmer.id, 'rebook', input)).status, 'pending');
});

test('confirmed tractor jobs and their travel buffers block spray slots', async () => {
  const { service, farmer, operator, input, slot, date, rows } = fixture();
  operator.tractorTravelBufferMinutes = 30;
  rows.get(Booking).push({ workerId: operator.id, status: 'confirmed', request: {
    serviceType: 'tractor', startDate: date, endDate: date,
    startAt: new Date(slot(10)), durationHours: 1,
  } });
  const { slots } = await service.getSlots(operator.id, date);
  assert.equal(slots.find((item) => item.id === slot(9)).available, false);
  assert.equal(slots.find((item) => item.id === slot(10)).available, false);
  assert.equal(slots.find((item) => item.id === slot(11)).available, false);
  assert.equal(slots.find((item) => item.id === slot(12)).available, true);
  await assert.rejects(service.book(farmer.id, 'tractor-buffer', { ...input, slotId: slot(11) }), status(409));
  assert.equal((await service.book(farmer.id, 'after-buffer', { ...input, slotId: slot(12) })).status, 'pending');
});

test('discovery respects service radius and offline operators have no available slots', async () => {
  const { service, operator, profile, date } = fixture();
  assert.equal((await service.listOperators({ latitude: 17.45, longitude: 78.38, date })).operators[0].id, operator.id);
  assert.equal((await service.listOperators({ latitude: 19, longitude: 78.38 })).operators.length, 0);
  await assert.rejects(service.listOperators({ latitude: 17.45 }), status(400));
  profile.available = false;
  assert.equal((await service.listOperators({ date })).operators.length, 0);
  assert.ok((await service.getSlots(operator.id, date)).slots.every((slot) => !slot.available));
});

test('only the invited operator can accept; confirmed bookings continue to block the slot', async () => {
  const { service, farmer, operator, other, input, slot, date, rows } = fixture();
  const booking = await service.book(farmer.id, 'accept', input);
  assert.ok(rows.get(SprayBooking)[0].expiresAt > new Date());
  await assert.rejects(service.respond(booking.id, farmer.id, 'accepted'), status(403));
  await assert.rejects(service.respond(booking.id, other.id, 'accepted'), status(403));
  const accepted = await service.respond(booking.id, operator.id, 'accepted');
  assert.equal(accepted.status, 'confirmed');
  assert.ok(accepted.respondedAt instanceof Date);
  assert.equal((await service.respond(booking.id, operator.id, 'accepted')).status, 'confirmed');
  await assert.rejects(service.respond(booking.id, operator.id, 'declined'), status(409));
  assert.equal((await service.getSlots(operator.id, date)).slots.find((item) => item.id === slot(8)).available, false);
  assert.equal((await service.farmerBookings(farmer.id)).bookings[0].status, 'confirmed');
});

test('decline releases the held slot and permits a new request', async () => {
  const { service, farmer, operator, input, slot, date } = fixture();
  const booking = await service.book(farmer.id, 'decline', input);
  const declined = await service.respond(booking.id, operator.id, 'declined');
  assert.equal(declined.status, 'declined');
  assert.equal((await service.respond(booking.id, operator.id, 'declined')).status, 'declined');
  await assert.rejects(service.respond(booking.id, operator.id, 'accepted'), status(409));
  assert.equal((await service.getSlots(operator.id, date)).slots.find((item) => item.id === slot(8)).available, true);
  assert.equal((await service.book(farmer.id, 'new-request', input)).status, 'pending');
});

test('expired holds cannot be accepted and release the slot for a new request', async () => {
  const { service, farmer, operator, input, slot, date, rows } = fixture();
  const booking = await service.book(farmer.id, 'expire', input);
  const stored = rows.get(SprayBooking)[0];
  assert.ok(stored.expiresAt.getTime() <= Date.now() + 15 * 60000);
  stored.expiresAt = new Date(Date.now() - 1000);
  assert.equal((await service.getSlots(operator.id, date)).slots.find((item) => item.id === slot(8)).available, true);
  await assert.rejects(service.respond(booking.id, operator.id, 'accepted'), status(409));
  assert.equal(stored.status, 'expired');
  await assert.rejects(service.cancel(booking.id, farmer.id), status(409));
  assert.equal((await service.book(farmer.id, 'replacement', input)).status, 'pending');
});

test('acceptance rechecks operator availability and simultaneous decisions cannot both win', async () => {
  const { service, farmer, operator, profile, input, rows } = fixture();
  const booking = await service.book(farmer.id, 'decide', input);
  profile.available = false;
  await assert.rejects(service.respond(booking.id, operator.id, 'accepted'), status(409));
  assert.equal(rows.get(SprayBooking)[0].status, 'pending');
  profile.available = true;
  const results = await Promise.allSettled([
    service.respond(booking.id, operator.id, 'accepted'),
    service.respond(booking.id, operator.id, 'declined'),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.find((result) => result.status === 'rejected').reason.getStatus(), 409);
});

test('hold expiry is capped at the slot start', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2030-01-10T07:55:00+05:30') });
  const { service, farmer, input } = fixture();
  const slotId = new Date('2030-01-10T08:00:00+05:30').toISOString();
  const booking = await service.book(farmer.id, 'near-start', { ...input, slotId });
  assert.equal(booking.expiresAt.toISOString(), slotId);
});

test('acceptance rechecks other commitments made after the request', async () => {
  const { service, farmer, operator, input, rows, slot } = fixture();
  const booking = await service.book(farmer.id, 'new-commitment', input);
  operator.tractorManualBlocks = [{ startAt: slot(8), durationHours: 1 }];
  await assert.rejects(service.respond(booking.id, operator.id, 'accepted'), status(409));
  assert.equal(rows.get(SprayBooking)[0].status, 'pending');
  assert.equal((await service.respond(booking.id, operator.id, 'declined')).status, 'declined');
});
