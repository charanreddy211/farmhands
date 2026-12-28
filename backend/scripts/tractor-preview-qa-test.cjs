// Focused checks for the free-slot and journey previews.
// Run from backend with: node scripts/tractor-preview-qa-test.cjs
const assert = require('node:assert/strict');
require('ts-node/register');
const { tractorIntervalsConflict, isWithinTractorOnlineHours } = require('../src/common/tractor-availability');
const { isValidTractorDurationHours } = require('../src/common/tractor-duration');
const { canAdvanceTractorProgress } = require('../src/requests/tractor-progress');

const at = (time) => new Date(`2030-01-07T${time}:00+05:30`);
const conflict = (time, hours = 1) => tractorIntervalsConflict(at('09:00'), 1, at(time), hours, 30);
for (const [time, expected] of [
  ['07:30', false], ['07:45', true], ['09:00', true],
  ['10:00', true], ['10:29', true], ['10:30', false],
]) {
  assert.equal(conflict(time), expected, `09:00–10:00 plus travel, requested ${time}`);
}
assert.equal(conflict('10:30', 1.25), false, 'A 75-minute job fits after the buffer');
assert.equal(conflict('07:15', 1.25), false, 'A 75-minute job fits before the buffer');
assert.equal(conflict('07:16', 1.25), true, 'One minute inside the buffer is blocked');
for (const minutes of [1, 15, 60, 75, 1439, 1440]) {
  assert.equal(isValidTractorDurationHours(minutes / 60), true, `${minutes} minutes`);
}
for (const hours of [0, -1, 24.01, NaN, Infinity, 1.001]) {
  assert.equal(isValidTractorDurationHours(hours), false, `Invalid duration ${hours}`);
}
assert.equal(isWithinTractorOnlineHours('06:00', '18:00', at('16:45'), 1.25), true);
assert.equal(isWithinTractorOnlineHours('06:00', '18:00', at('16:46'), 1.25), false);
assert.equal(isWithinTractorOnlineHours('00:00', '24:00', at('23:30'), 1), true);

const stages = ['accepted', 'on_the_way', 'arrived', 'working', 'done'];
const allowed = new Set(['accepted:on_the_way', 'on_the_way:arrived', 'arrived:done', 'arrived:working', 'working:done']);
for (const from of stages) {
  for (const to of stages) {
    assert.equal(canAdvanceTractorProgress(from, to), allowed.has(`${from}:${to}`), `${from} → ${to}`);
  }
}
assert.equal(canAdvanceTractorProgress(null, 'on_the_way'), true);
assert.equal(canAdvanceTractorProgress(null, 'done'), false);
console.log('Tractor preview QA checks passed.');
