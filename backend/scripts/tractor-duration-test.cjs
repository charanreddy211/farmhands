const assert = require('node:assert/strict');
require('ts-node/register');
const { isValidTractorDurationHours } = require('../src/common/tractor-duration');
const { tractorIntervalsConflict, isWithinTractorOnlineHours } = require('../src/common/tractor-availability');

for (const hours of [1 / 60, 1, 1.25, 95 / 60, 24]) assert.equal(isValidTractorDurationHours(hours), true);
for (const hours of [0, -1, 25, NaN, Infinity, 1.001, null, undefined]) assert.equal(isValidTractorDurationHours(hours), false);
const start = new Date('2027-01-05T09:30:00+05:30');
const end = new Date('2027-01-05T10:45:00+05:30');
assert.equal(tractorIntervalsConflict(start, 1.25, new Date('2027-01-05T10:44:00+05:30'), 1, 0), true);
assert.equal(tractorIntervalsConflict(start, 1.25, end, 1, 0), false);
assert.equal(tractorIntervalsConflict(start, 1.25, end, 1, 30), true);
assert.equal(isWithinTractorOnlineHours('09:00', '10:45', start, 1.25), true);
assert.equal(isWithinTractorOnlineHours('09:00', '10:30', start, 1.25), false);
console.log('Tractor minute-duration and availability checks passed.');
