require('reflect-metadata');
require('ts-node/register');
const test = require('node:test');
const assert = require('node:assert/strict');
const { AdminOperationsService } = require('./admin-operations.service');
const { verifyPassword } = require('../admin/staff-security');

test('only admins can create staff and creation records an audit without the password', async () => {
  const calls = [];
  let actorRole = 'admin';
  let duplicate = false;
  const manager = { query: async (sql, args) => {
    calls.push({ sql, args });
    if (sql.includes('FOR SHARE OF s, t')) return [{ id: 'actor', email: 'admin@example.com', role: actorRole, enabled: true }];
    if (sql.includes('INSERT INTO admin_staff')) return duplicate ? [] : [{ id: 'new-id', email: 'staff@example.com', role: 'support' }];
    return [];
  } };
  const service = new AdminOperationsService({ transaction: async fn => fn(manager) });
  const req = { staff: { id: 'actor' }, staffTokenHash: 'hash' };
  const input = { email: 'Staff@Example.com', password: 'a long staff password', role: 'support' };
  assert.equal((await service.createStaff(input, req)).id, 'new-id');
  const insert = calls.find(c => c.sql.includes('INSERT INTO admin_staff'));
  assert.equal(insert.args[0], 'staff@example.com');
  assert.equal(await verifyPassword(input.password, insert.args[1]), true);
  const audit = calls.find(c => c.sql.includes('INSERT INTO admin_operation_audit'));
  assert.ok(audit);
  assert.equal(JSON.stringify(audit).includes(input.password), false);
  duplicate = true;
  await assert.rejects(service.createStaff(input, req), e => e.getStatus() === 409);
  actorRole = 'support';
  await assert.rejects(service.createStaff(input, req), e => e.getStatus() === 403);
  await assert.rejects(service.createStaff({ ...input, role: 'verifier' }, req), e => e.getStatus() === 400);
});

test('rejects empty decision notes before opening a transaction', async () => {
  const service = new AdminOperationsService({ transaction: () => { throw new Error('unexpected transaction'); } });
  await assert.rejects(service.updateSupport('id', 'resolved', '  ', {}), e => e.getStatus() === 400);
});

test('support decisions recheck staff access and record the audit in the transaction', async () => {
  const queries = [];
  const manager = { query: async (sql, args) => {
    queries.push({ sql, args });
    if (sql.includes('FOR SHARE OF s, t')) return [{ id: 'staff', email: 'staff@example.com', role: 'support', enabled: true }];
    if (sql.includes('FROM support_tickets WHERE')) return [{ status: 'open' }];
    if (sql.includes('SELECT * FROM')) return [{ id: 'ticket', name: 'Help', detail: '', category: 'support', status: 'resolved', date: new Date() }];
    return [];
  } };
  const service = new AdminOperationsService({ transaction: async fn => fn(manager) });
  const result = await service.updateSupport('ticket', 'resolved', 'Handled', { staff: { id: 'staff' }, staffTokenHash: 'hash' });
  assert.equal(result.status, 'resolved');
  assert.ok(queries.some(q => q.sql.includes('INSERT INTO admin_operation_audit') && q.args.includes('Handled')));
});

test('rejects invalid report transitions and unauthorized staff', async () => {
  const req = { staff: { id: 'staff' }, staffTokenHash: 'hash' };
  const manager = { query: async sql => {
    if (sql.includes('FOR SHARE OF s, t')) return [{ id: 'staff', role: 'support', enabled: true }];
    if (sql.includes('FROM support_reports WHERE')) return [{ id: 'report' }];
    if (sql.includes('FROM admin_report_reviews')) return [];
    throw new Error('Unexpected write');
  } };
  const service = new AdminOperationsService({ transaction: async fn => fn(manager) });
  await assert.rejects(service.updateReport('report', 'resolved', 'Done', req), e => e.getStatus() === 409);
  const denied = new AdminOperationsService({ transaction: async fn => fn({ query: async () => [{ enabled: true, role: 'analyst' }] }) });
  await assert.rejects(denied.updateSupport('ticket', 'resolved', 'Done', req), e => e.getStatus() === 403);
});

test('staff access changes cannot target the current administrator', async () => {
  const manager = { query: async sql => {
    if (sql.includes('ORDER BY id FOR UPDATE')) return [{ id: 'actor', role: 'admin', enabled: true }];
    if (sql.includes('FOR SHARE OF s, t')) return [{ id: 'actor', email: 'admin@example.com', role: 'admin', enabled: true }];
    throw new Error('Unexpected write');
  } };
  const service = new AdminOperationsService({ transaction: async fn => fn(manager) });
  await assert.rejects(service.updateStaff('actor', { enabled: false, reason: 'Change' },
    { staff: { id: 'actor' }, staffTokenHash: 'hash' }), e => e.getStatus() === 400);
});
