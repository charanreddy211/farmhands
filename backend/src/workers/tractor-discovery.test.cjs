const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

// Load the production TypeScript without creating build files.
require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  module._compile(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, filename);
};
const { tractorDaySlots } = require('./tractor-discovery.ts');
const base = { date: '2027-01-05', enabled: true, startTime: '06:00', endTime: '18:00',
  durationHours: 1, bufferMinutes: 30, bookings: [], now: new Date('2027-01-04T00:00:00Z') };
const status = (slots, time) => slots.find(slot => slot.time === time)?.status;

test('short jobs use their full duration and expose quarter-hour starts', () => {
  const bookings = [{ startDate: base.date, endDate: base.date, serviceType: 'tractor',
    startAt: '2027-01-05T09:00:00+05:30', durationHours: 1 }];
  const short = tractorDaySlots({ ...base, bufferMinutes: 0, durationHours: 25 / 60, bookings });
  const longer = tractorDaySlots({ ...base, bufferMinutes: 0, durationHours: 45 / 60, bookings });
  assert.equal(status(short, '08:30'), 'available');
  assert.equal(status(short, '08:15'), 'available');
  assert.equal(status(longer, '08:15'), 'available');
  assert.equal(status(longer, '08:30'), 'booked');
  assert.equal(status(short, '10:15'), 'available');
});

test('bookings and manual blocks protect both travel boundaries', () => {
  const slots = tractorDaySlots({ ...base, bookings: [{ startDate: base.date, endDate: base.date,
    serviceType: 'tractor', startAt: '2027-01-05T08:00:00+05:30', durationHours: 1.25 }],
    manualBlocks: [{ id: 'x', farmerName: 'Phone', startAt: '2027-01-05T12:00:00+05:30', durationHours: 1 }] });
  assert.equal(status(slots, '07:00'), 'travel');
  assert.equal(status(slots, '08:00'), 'booked');
  assert.equal(status(slots, '09:45'), 'available');
  assert.equal(status(slots, '12:00'), 'booked');
  assert.equal(status(slots, '13:00'), 'travel');
  assert.equal(status(slots, '13:30'), 'available');
});

test('lead time, duration and disabled dates apply', () => {
  const slots = tractorDaySlots({ ...base, now: new Date('2027-01-05T06:07:12+05:30'), durationHours: 2 });
  assert.equal(slots.find(slot => slot.status === 'available')?.time, '06:18');
  assert.equal(status(slots, '17:00'), 'unavailable');
  assert.ok(tractorDaySlots({ ...base, enabled: false }).every(slot => slot.status === 'unavailable'));
});

test('legacy date bookings and overnight intervals block the requested day', () => {
  const legacy = tractorDaySlots({ ...base, bookings: [{ startDate: base.date, endDate: base.date,
    serviceType: 'labour', startAt: null, durationHours: null }] });
  assert.ok(legacy.every(slot => slot.status === 'booked'));
  const overnight = tractorDaySlots({ ...base, bookings: [{ startDate: '2027-01-04', endDate: base.date,
    serviceType: 'tractor', startAt: '2027-01-04T23:00:00+05:30', durationHours: 8 }] });
  assert.equal(status(overnight, '06:00'), 'booked');
  assert.equal(status(overnight, '07:00'), 'travel');
  assert.equal(status(overnight, '07:30'), 'available');
});
