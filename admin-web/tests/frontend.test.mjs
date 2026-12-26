import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const src = fileURLToPath(new URL('../src/', import.meta.url));
const source = await readFile(resolve(src, 'admin-model.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const { normalize, canAccess } = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

test('staff navigation matches server role boundaries', () => {
  assert.equal(canAccess('admin', 'staff'), true);
  assert.equal(canAccess('support', 'support'), true);
  assert.equal(canAccess('support', 'staff'), false);
  assert.equal(canAccess('verifier', 'users'), true);
  assert.equal(canAccess('verifier', 'verification'), false);
  assert.equal(canAccess('verifier', 'reports'), false);
  assert.equal(canAccess('analyst', 'bookings'), true);
  assert.equal(canAccess('analyst', 'users'), false);
});

test('normalizes real booking and user response shapes', () => {
  const booking = normalize('bookings', { requestId: 'r', workerId: 'w', farmerName: 'Ravi', workerName: 'Ramu',
    serviceType: 'tractor', status: 'confirmed', tractorProgress: 'on_the_way', startDate: '2026-12-18' });
  assert.equal(booking.id, 'r:w');
  assert.equal(booking.status, 'On the way');
  assert.equal(booking.amount, null);
  const user = normalize('users', { id: 'u', firstName: 'Ravi', roles: ['farmer', 'labour'],
    tractorServiceMode: 'driver_only', onboardingComplete: true, createdAt: '2026-12-18T12:00:00Z' });
  assert.match(user.category, /Farm worker/);
  assert.match(user.category, /Tractor driver/);
  assert.equal(user.status, 'Active');
});

test('normalizes support, review and audit records', () => {
  assert.equal(normalize('support', { id: 't', subject: 'Help', message: 'Details', status: 'in_progress', createdAt: '2026-12-18' }).status, 'In Progress');
  assert.equal(normalize('reports', { id: 'r', reason: 'no_show', action: 'report', status: 'reviewing', createdAt: '2026-12-18' }).status, 'Reviewing');
  assert.equal(normalize('audit', { id: 'a', name: 'admin', detail: 'Resolved', category: 'support', status: 'resolved', date: '2026-12-18' }).status, 'Resolved');
});

test('entry point local imports resolve', async () => {
  const entry = resolve(src, 'main.tsx');
  const main = await readFile(entry, 'utf8');
  const imports = [...main.matchAll(/\bfrom\s+['"](\.[^'"]+)['"]|\bimport\s+['"](\.[^'"]+)['"]/g)];
  for (const match of imports) {
    const base = resolve(dirname(entry), match[1] || match[2]);
    const found = await Promise.all([base, base + '.ts', base + '.tsx'].map(path => access(path).then(() => true, () => false)));
    assert.ok(found.some(Boolean), 'Missing import: ' + base);
  }
});
