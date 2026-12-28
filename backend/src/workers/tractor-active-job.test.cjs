const { test } = require('node:test');
const assert = require('node:assert/strict');
const { hasLaterSlotAfterActiveJob } = require('../common/tractor-active-job');
const { tractorFreeSlots } = require('../common/tractor-free-slots');

const at = (time) => new Date(`2030-01-10T${time}:00+05:30`);
const job = { workerId: 'driver', startAt: at('09:00'), durationHours: 2, farm: null };

test('an active job permits a later request only after its travel buffer', () => {
  assert.equal(hasLaterSlotAfterActiveJob([job], at('11:29'), 30), false);
  assert.equal(hasLaterSlotAfterActiveJob([job], at('11:30'), 30), true);
  assert.equal(hasLaterSlotAfterActiveJob([], at('12:00'), 30), false);
});

test('discovery can show the later free slot while the current job is occupied', () => {
  const slots = tractorFreeSlots({ date: '2030-01-10', startTime: '06:00', endTime: '18:00',
    durationHours: 1, travelBufferMinutes: 30, bookings: [job], now: at('10:00') });
  assert.equal(slots.nextFreeSlot.startAt, at('11:30').toISOString());
});
