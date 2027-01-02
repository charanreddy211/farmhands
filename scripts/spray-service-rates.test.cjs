const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const Module = require('node:module');

const source = fs.readFileSync(require('node:path').join(__dirname, '../components/sprayServiceRates.ts'), 'utf8');
const compiled = ts.transpile(source, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 });
const helper = new Module(__filename, module);
helper._compile(compiled, __filename);
const { sprayServiceRates, selectedSprayRate } = helper.exports;

test('separate equipment prices remain distinct when selected', () => {
  const rates = sprayServiceRates({ ratePerAcre: 500, equipment: 'Drone; Pump', serviceRates: { drone: 800, petrolPump: 350 } });
  assert.equal(selectedSprayRate(rates, 'drone').ratePerAcre, 800);
  assert.equal(selectedSprayRate(rates, 'petrolPump').ratePerAcre, 350);
  assert.equal(selectedSprayRate(rates, null), undefined);
});

test('legacy profiles retain their rate and unavailable services cannot be selected', () => {
  const rates = sprayServiceRates({ ratePerAcre: 500, equipment: 'Drone' });
  assert.equal(selectedSprayRate(rates, null).ratePerAcre, 500);
  assert.deepEqual(sprayServiceRates({ ratePerAcre: 500, equipment: 'Drone', serviceRates: {} }), []);
});
