const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canTakeScheduledTractorSlot, isLiveTractorOffer, tractorOfferExpiresAt } = require('../common/tractor-offer-expiry');
const at = (day, time) => new Date(`2030-01-${day}T${time}:00+05:30`);
const driver = { tractorOnline: true, tractorAvailableDates: [], tractorOnlineStartTime: '06:00', tractorOnlineEndTime: '18:00' };

test('online drivers can accept a later slot today without a saved day', () => {
  assert.equal(canTakeScheduledTractorSlot(driver, at('10', '10:30'), 1, at('10', '09:00')), true);
  assert.equal(canTakeScheduledTractorSlot({ ...driver, tractorOnline: false }, at('10', '10:30'), 1, at('10', '09:00')), false);
  assert.equal(canTakeScheduledTractorSlot(driver, at('11', '10:30'), 1, at('10', '09:00')), false);
});
test('future dates still require a saved day and working hours', () => {
  const scheduled = { ...driver, tractorOnline: false, tractorAvailableDates: ['2030-01-11'] };
  assert.equal(canTakeScheduledTractorSlot(scheduled, at('11', '17:00'), 1, at('10', '09:00')), true);
  assert.equal(canTakeScheduledTractorSlot(scheduled, at('11', '17:01'), 1, at('10', '09:00')), false);
});
test('fixed same-day slots retain their start and expire by that time', () => {
  const created = at('10', '09:00');
  assert.equal(isLiveTractorOffer(at('10', '10:30'), created), false);
  assert.equal(tractorOfferExpiresAt(at('10', '10:30'), created).getTime(), at('10', '10:30').getTime());
  assert.equal(isLiveTractorOffer(created, created), true);
});
