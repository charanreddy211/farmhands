// Run with node --require ts-node/register src/workers/tractor-free-slots.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { tractorFreeSlots } = require('../common/tractor-free-slots');

const date = '2030-01-10';
const at = (time, day = date) => new Date(`${day}T${time}:00+05:30`).toISOString();
const base = {
  date, startTime: '06:00', endTime: '18:00', durationHours: 1,
  travelBufferMinutes: 30, bookings: [], now: new Date('2030-01-09T12:00:00+05:30'),
};

test('returns continuous intervals around bookings and travel buffers', () => {
  const result = tractorFreeSlots({ ...base, bookings: [{ startAt: new Date(at('09:00')), durationHours: 1 }] });
  assert.deepEqual(result.nextFreeSlot, { startAt: at('06:00'), endAt: at('07:00') });
  assert.deepEqual(result.availableIntervals, [
    { startAt: at('06:00'), endAt: at('08:30') },
    { startAt: at('10:30'), endAt: at('18:00') },
  ]);
});

test('finds the next minute after adjacent and overlapping reservations', () => {
  const result = tractorFreeSlots({ ...base, now: new Date(at('08:00')), durationHours: 1.25,
    bookings: [{ startAt: new Date(at('06:00')), durationHours: 3 },
      { startAt: new Date(at('08:30')), durationHours: 1.25 }] });
  assert.deepEqual(result.nextFreeSlot, { startAt: at('10:15'), endAt: at('11:30') });
});

test('phone reservations and buffers block the same intervals', () => {
  const result = tractorFreeSlots({ ...base, now: new Date(at('09:00')), manualBlocks: [
    { id: 'test', farmerName: 'Private', startAt: at('09:00'), durationHours: 2 },
  ] });
  assert.deepEqual(result.nextFreeSlot, { startAt: at('11:30'), endAt: at('12:30') });
  assert.doesNotMatch(JSON.stringify(result), /Private/);
});

test('respects duration, current time, and adjacent-day bookings', () => {
  assert.equal(tractorFreeSlots({ ...base, now: new Date(at('17:30')) }).nextFreeSlot, null);
  const result = tractorFreeSlots({ ...base, bookings: [
    { startAt: new Date(at('23:00', '2030-01-09')), durationHours: 8 },
  ] });
  assert.deepEqual(result.nextFreeSlot, { startAt: at('07:30'), endAt: at('08:30') });
});

test('supports full-day overnight jobs and rejects invalid windows', () => {
  const result = tractorFreeSlots({ ...base, startTime: '00:00', endTime: '24:00', durationHours: 24 });
  assert.deepEqual(result.nextFreeSlot, { startAt: at('00:00'), endAt: at('00:00', '2030-01-11') });
  assert.equal(tractorFreeSlots({ ...base, startTime: '18:00', endTime: '06:00' }).nextFreeSlot, null);
});
