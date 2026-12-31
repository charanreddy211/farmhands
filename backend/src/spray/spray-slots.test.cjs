// Run from backend: node --require ts-node/register --test src/spray/spray-slots.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spraySlots, parseSpraySlot } = require('./spray-slots');

const date = '2030-01-10';
const at = (time, day = date) => new Date(`${day}T${time}:00+05:30`);
const before = at('05:00');

test('generates hourly India-time slots with adjacent, exclusive ends', () => {
  const slots = spraySlots(date, before);
  assert.equal(slots.length, 12);
  assert.equal(slots[0].startAt, at('06:00').toISOString());
  assert.equal(slots.at(-1).endAt, at('18:00').toISOString());
  for (const [index, slot] of slots.entries()) {
    assert.equal(slot.id, slot.startAt);
    assert.equal(new Date(slot.endAt) - new Date(slot.startAt), 3600000);
    assert.equal(slot.available, true);
    if (index) assert.equal(slots[index - 1].endAt, slot.startAt);
  }
});

test('started slots are unavailable, including at the exact start boundary', () => {
  const slots = spraySlots(date, at('08:00'));
  assert.equal(slots[2].available, false);
  assert.equal(slots[3].available, true);
  assert.throws(() => parseSpraySlot(slots[2].id, at('08:00')), (error) => error.getStatus() === 400);
});

test('accepts canonical slot IDs and rejects invalid, off-grid and past IDs', () => {
  const id = at('09:00').toISOString();
  assert.deepEqual(parseSpraySlot(id, before), { start: at('09:00'), end: at('10:00') });
  for (const invalid of ['bad', at('09:30').toISOString(), `${date}T09:00:00+05:30`,
    at('18:00').toISOString(), at('09:00', '2030-01-09').toISOString()]) {
    assert.throws(() => parseSpraySlot(invalid, before), (error) => error.getStatus() === 400);
  }
});

test('rejects malformed and nonexistent calendar dates', () => {
  for (const invalid of ['2030-02-30', '2030-13-01', '2030-1-10', '', 'not-a-date']) {
    assert.throws(() => spraySlots(invalid, before), (error) => error.getStatus() === 400);
  }
});

test('flexible slots use the requested duration and stay within service hours', () => {
  const slots = spraySlots(date, before, 25, true);
  assert.equal(slots[0].endAt, new Date(at('06:00').getTime() + 25 * 60000).toISOString());
  assert.equal(slots[1].startAt, at('06:15').toISOString());
  assert.ok(new Date(slots.at(-1).endAt) <= at('18:00'));
  assert.deepEqual(parseSpraySlot(slots[1].id, before, 25), {
    start: at('06:15'), end: new Date(at('06:15').getTime() + 25 * 60000),
  });
  for (const duration of [0, 7, 721, NaN]) {
    assert.throws(() => spraySlots(date, before, duration, true), (error) => error.getStatus() === 400);
  }
});
