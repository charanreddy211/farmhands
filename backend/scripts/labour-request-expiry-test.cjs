require('ts-node/register');
const assert = require('node:assert/strict');
const { labourRequestExpiresAt } = require('../src/common/labour-request-expiry');

const created = new Date('2026-12-27T10:00:00+05:30');
assert.equal(labourRequestExpiresAt('2026-12-30', created).toISOString(), '2026-12-28T04:30:00.000Z');
assert.equal(labourRequestExpiresAt('2026-12-28', created).toISOString(), '2026-12-28T00:30:00.000Z');
assert.ok(labourRequestExpiresAt('2026-12-27', created) < created);
console.log('Labour request expiry checks passed.');
