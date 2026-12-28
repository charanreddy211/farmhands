import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');

async function loadTypeScript(path, imports = {}) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const module = { exports: {} };
  runInNewContext(outputText, {
    module, exports: module.exports, URLSearchParams,
    require: name => {
      if (!(name in imports)) throw new Error('Unexpected import: ' + name);
      return imports[name];
    },
  });
  return module.exports;
}

const model = await loadTypeScript('../src/admin-model.ts');
const progress = await loadTypeScript('../../backend/src/requests/tractor-progress.ts');

test('record search trims input, encodes special characters and retains pagination', async () => {
  const requests = [];
  const api = await loadTypeScript('../src/admin-api.ts', {
    './admin-model': model,
    './api': { apiRequest: async path => { requests.push(path); return { items: [], total: 0 }; } },
  });
  await api.adminApi.section('support', '  farm & road  ', 'In progress', 25);
  const url = new URL(requests[0], 'http://localhost');
  assert.equal(url.pathname, '/admin/support');
  assert.equal(url.searchParams.get('q'), 'farm & road');
  assert.equal(url.searchParams.get('status'), 'in_progress');
  assert.equal(url.searchParams.get('offset'), '25');
  assert.equal(url.searchParams.get('limit'), '25');
});

test('blank search clears the query and role filters remain distinct from status filters', async () => {
  const requests = [];
  const api = await loadTypeScript('../src/admin-api.ts', {
    './admin-model': model,
    './api': { apiRequest: async path => { requests.push(path); return { items: [], total: 0 }; } },
  });
  await api.adminApi.section('users', '   ', 'Farm worker', 0);
  const params = new URL(requests[0], 'http://localhost').searchParams;
  assert.equal(params.has('q'), false);
  assert.equal(params.get('role'), 'labour');
  assert.equal(params.has('status'), false);
});

test('tractor journey permits sequential transitions and rejects skips and reversals', () => {
  for (const [from, to] of [[null, 'on_the_way'], ['on_the_way', 'arrived'], ['arrived', 'working'], ['working', 'done'], ['arrived', 'done']]) {
    assert.equal(progress.canAdvanceTractorProgress(from, to), true, `${from} → ${to}`);
  }
  for (const [from, to] of [['accepted', 'arrived'], ['on_the_way', 'done'], ['arrived', 'on_the_way'], ['done', 'done']]) {
    assert.equal(progress.canAdvanceTractorProgress(from, to), false, `${from} → ${to}`);
  }
});

test('admin shows arrival for confirmed tractor bookings', { todo: 'Admin normalization currently drops arrived progress' }, () => {
  const booking = model.normalize('bookings', { requestId: 'r', workerId: 'w', serviceType: 'tractor', status: 'confirmed', tractorProgress: 'arrived' });
  assert.equal(booking.status, 'At the farm');
});

test('admin shows completed tractor progress even if booking status lags', { todo: 'Confirm desired display policy for inconsistent records' }, () => {
  const booking = model.normalize('bookings', { requestId: 'r', workerId: 'w', serviceType: 'tractor', status: 'confirmed', tractorProgress: 'done' });
  assert.equal(booking.status, 'Completed');
});
