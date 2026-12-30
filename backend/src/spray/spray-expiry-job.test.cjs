// Run with node --require ts-node/register --test src/spray/spray-expiry-job.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { SprayService } = require('./spray.service');
const { SprayBooking } = require('./spray.entity');
const { NotificationOutbox } = require('../notifications/notification-outbox.entity');

test('recurring expiry releases abandoned holds and writes one notification', async () => {
  const now = Date.now();
  const rows = [
    { id: 'expired', operatorId: 'operator', farmerId: 'farmer', status: 'pending', expiresAt: new Date(now - 1) },
    { id: 'live', operatorId: 'operator', farmerId: 'farmer', status: 'pending', expiresAt: new Date(now + 60000) },
    { id: 'confirmed', operatorId: 'operator', farmerId: 'farmer', status: 'confirmed', expiresAt: new Date(now - 1) },
  ];
  const notifications = [];
  const bookingRepo = {
    createQueryBuilder: () => ({
      select() { return this; },
      where() { return this; },
      async getRawMany() {
        return [...new Set(rows.filter((row) => row.status === 'pending' && row.expiresAt <= new Date())
          .map((row) => row.operatorId))].map((operatorId) => ({ operatorId }));
      },
    }),
    find: async ({ where }) => rows.filter((row) => row.operatorId === where.operatorId && row.status === where.status),
    save: async (row) => row,
  };
  const outbox = { create: (row) => row, save: async (row) => { notifications.push(row); } };
  let locks = 0;
  const manager = {
    query: async (sql) => { assert.match(sql, /pg_advisory_xact_lock/); locks++; },
    getRepository: (entity) => entity === SprayBooking ? bookingRepo : entity === NotificationOutbox ? outbox : null,
  };
  const handlers = new Map();
  const jobs = {
    registerHandler: (type, handler) => handlers.set(type, handler),
    ensureRecurringJob: async (key, type) => { assert.equal(key, 'spray-expiry'); assert.equal(type, 'spray.expire'); },
  };
  const service = new SprayService({ transaction: (action) => action(manager) }, null, null, bookingRepo, jobs);
  await service.onModuleInit();
  await handlers.get('spray.expire')();
  await handlers.get('spray.expire')();
  assert.deepEqual(rows.map((row) => row.status), ['expired', 'pending', 'confirmed']);
  assert.equal(locks, 1);
  assert.equal(notifications.length, 1);
  assert.deepEqual(notifications[0].recipientIds, ['farmer']);
});
