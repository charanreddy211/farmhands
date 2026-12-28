const assert = require('node:assert/strict');
require('ts-node/register');
const { canAdvanceTractorProgress: canAdvance } = require('../src/requests/tractor-progress');

for (const [from, to] of [[null, 'on_the_way'], ['accepted', 'on_the_way'], ['on_the_way', 'arrived'], ['arrived', 'done'], ['arrived', 'working'], ['working', 'done']]) {
  assert.equal(canAdvance(from, to), true, `${from} -> ${to} should be allowed`);
}
for (const [from, to] of [['accepted', 'done'], ['accepted', 'arrived'], ['on_the_way', 'done'], ['arrived', 'on_the_way'], ['done', 'arrived'], ['done', 'done'], ['on_the_way', 'on_the_way']]) {
  assert.equal(canAdvance(from, to), false, `${from} -> ${to} should be rejected`);
}
console.log('Tractor journey transition checks passed.');
