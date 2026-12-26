require('reflect-metadata');
require('ts-node/register');
const test = require('node:test');
const assert = require('node:assert/strict');
const { hashPassword, verifyPassword, newStaffToken, tokenHash } = require('./staff-security');
const { StaffGuard } = require('./staff-auth');
const { AdminService } = require('./admin.service');
const { localSetupAllowed, matchesSetupKey } = require('./staff-setup');
const { StaffAuthController } = require('./staff-auth');

test('local setup requires a loopback connection and trusted development origin', () => {
  const request = { socket: { remoteAddress: '::1' }, headers: { origin: 'http://localhost:5173' } };
  assert.equal(localSetupAllowed(request, true, false), true);
  assert.equal(localSetupAllowed(request, true, true), false);
  assert.equal(localSetupAllowed(request, false, false), false);
  assert.equal(localSetupAllowed({ ...request, headers: { origin: 'https://evil.example' } }, true, false), false);
  assert.equal(localSetupAllowed({ ...request, socket: { remoteAddress: '192.0.2.1' } }, true, false), false);
  assert.equal(matchesSetupKey('a'.repeat(32), 'a'.repeat(32)), true);
  assert.equal(matchesSetupKey('b'.repeat(32), 'a'.repeat(32)), false);
  assert.equal(matchesSetupKey('short', 'short'), false);
});

test('first admin setup locks the staff table and refuses existing accounts', async () => {
  const previousKey = process.env.ADMIN_SETUP_KEY;
  process.env.ADMIN_SETUP_KEY = 'test-setup-key-'.repeat(4);
  const calls = [];
  let count = 0;
  const repository = { count: async () => count, save: async row => { calls.push(row); } };
  const manager = { query: async sql => { calls.push(sql); }, getRepository: () => repository };
  const controller = new StaffAuthController({ manager: { transaction: fn => fn(manager) } }, {});
  const body = { email: 'ADMIN@example.com', password: 'a long test password', setupKey: process.env.ADMIN_SETUP_KEY };
  try {
    assert.deepEqual(await controller.setup(body, {}), { created: true });
    assert.match(calls[0], /LOCK TABLE/);
    assert.equal(calls[1].email, 'admin@example.com');
    assert.equal(calls[1].role, 'admin');
    assert.equal(await verifyPassword(body.password, calls[1].passwordHash), true);
    count = 1;
    await assert.rejects(controller.setup(body, {}), e => e.getStatus() === 409);
    await assert.rejects(controller.setup({ ...body, setupKey: 'wrong' }, {}), e => e.getStatus() === 403);
  } finally {
    if (previousKey === undefined) delete process.env.ADMIN_SETUP_KEY;
    else process.env.ADMIN_SETUP_KEY = previousKey;
  }
});

test('password hashes are salted and reject wrong or missing credentials', async () => {
  const a = await hashPassword('a long test password');
  const b = await hashPassword('a long test password');
  assert.notEqual(a, b);
  assert.equal(await verifyPassword('a long test password', a), true);
  assert.equal(await verifyPassword('wrong password', a), false);
  assert.equal(await verifyPassword('a long test password', null), false);
  assert.equal(await verifyPassword('a long test password', 'invalid'), false);
  await assert.rejects(hashPassword('short'));
  const token = newStaffToken();
  assert.equal(token.length, 43);
  assert.equal(tokenHash(token).length, 64);
});

test('staff guard rejects missing sessions and disallowed roles', async () => {
  const token = newStaffToken();
  const req = { headers: { authorization: `Bearer ${token}` } };
  const context = { switchToHttp: () => ({ getRequest: () => req }), getHandler: () => null, getClass: () => null };
  const reflector = { getAllAndOverride: () => ['admin'] };
  const noSession = new StaffGuard({ findOne: async () => null }, {}, reflector);
  await assert.rejects(noSession.canActivate(context), e => e.getStatus() === 401);
  const sessions = { findOne: async ({ where }) => {
    assert.equal(where.tokenHash, tokenHash(token));
    return { staffId: 'staff-id' };
  } };
  const staff = { findOne: async () => ({ id: 'staff-id', email: 'test@example.com', role: 'support' }) };
  await assert.rejects(new StaffGuard(sessions, staff, reflector).canActivate(context), e => e.getStatus() === 403);
  const permitted = new StaffGuard(sessions, staff, { getAllAndOverride: () => ['support'] });
  assert.equal(await permitted.canActivate(context), true);
  assert.equal(req.staff.role, 'support');
  req.headers.authorization = 'Bearer mobile.session.token';
  await assert.rejects(permitted.canActivate(context), e => e.getStatus() === 401);
});

test('overview fills UTC days and converts PostgreSQL counts', async () => {
  const today = new Date().toISOString().slice(0, 10);
  const db = { query: async sql => {
    if (sql.includes('AS "openTickets"')) return [{ users: '3', bookings: '4', openTickets: '1', pendingVerifications: '2', reports: '5', farmers: '2', workers: '2', drivers: '1', supportQueue: '3' }];
    if (sql.includes('FROM users WHERE "createdAt"')) return [{ date: today, total: '3', farmer: '2', labour: '2' }];
    return [{ date: today, count: '4' }];
  } };
  const result = await new AdminService(db).metrics(2);
  assert.equal(result.totals.users, 3);
  assert.equal(result.series.length, 2);
  assert.equal(result.series[0].bookings, 0);
  assert.deepEqual(result.series[1].registrations, { total: 3, farmer: 2, labour: 2 });
  assert.equal(result.series[1].bookings, 4);
});

test('search is parameterized and total uses the same filters', async () => {
  const calls = [];
  const db = { query: async (sql, params) => { calls.push({ sql, params }); return calls.length === 1 ? [{ total: '1' }] : [{ id: 'x' }]; } };
  const result = await new AdminService(db).users({ q: "x' OR true", role: 'farmer', limit: 5, offset: 0 });
  assert.equal(result.total, 1);
  assert.equal(calls[0].sql.includes("x' OR true"), false);
  assert.deepEqual(calls[0].params, ["x' OR true", 'farmer']);
  assert.deepEqual(calls[1].params, ["x' OR true", 'farmer', 5, 0]);
});
