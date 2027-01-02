// Run from backend: node --require ts-node/register --test src/spray/spray-http.contract.test.cjs
// Real Nest routing, validation and session guard with a stub service; no database.
require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { ConflictException, ValidationPipe } = require('@nestjs/common');
const { Reflector } = require('@nestjs/core');
const { Test } = require('@nestjs/testing');
const { AuthGuard } = require('../auth/auth.guard');
const { createSessionToken } = require('../auth/auth-token');
const { SprayController } = require('./spray.controller');
const { SprayService } = require('./spray.service');

test('spray routes enforce sessions, DTO validation and actor identity', async () => {
  const farmerId = randomUUID();
  const operatorId = randomUUID();
  const token = createSessionToken(farmerId, 0);
  const calls = [];
  const service = {
    saveProfile: async (actorId, input) => ({ actorId, input }),
    book: async (actorId, key, input) => {
      calls.push({ actorId, key, input });
      if (key === 'conflict') throw new ConflictException('Slot booked');
      return { id: 'booking', operatorId: input.operatorId };
    },
    getSlots: async (id, date) => ({ id, date, slots: [] }),
    cancel: async (id, actorId) => ({ id, actorId }),
    respond: async (id, actorId, status) => ({ id, actorId, status }),
  };
  const module = await Test.createTestingModule({
    controllers: [SprayController],
    providers: [{ provide: SprayService, useValue: service }],
  }).compile();
  const app = module.createNestApplication();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalGuards(new AuthGuard(new Reflector(), {
    findOne: async ({ where }) => where.id === farmerId ? { id: farmerId, sessionVersion: 0 } : null,
  }));
  await app.listen(0, '127.0.0.1');
  try {
    const base = await app.getUrl();
    const input = { operatorId, slotId: '2030-01-10T02:30:00.000Z', areaAcres: 2,
      location: { address: 'Akloor', latitude: 17.45, longitude: 78.38 }, crop: 'Paddy' };
    const request = (path, { method = 'GET', body, auth = token, key = 'test-key' } = {}) =>
      fetch(base + '/api/spray' + path, { method, headers: {
        ...(auth ? { Authorization: 'Bearer ' + auth } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      }, ...(body ? { body: JSON.stringify(body) } : {}) });
    assert.equal((await request('/bookings', { method: 'POST', body: input, auth: null })).status, 401);
    assert.equal((await request('/bookings', { method: 'POST', body: input, auth: 'invalid' })).status, 401);
    assert.equal((await request('/bookings', { method: 'POST', body: { ...input, farmerId: randomUUID() } })).status, 400);
    assert.equal((await request('/bookings', { method: 'POST', body: { ...input, areaAcres: -1 } })).status, 400);
    assert.equal((await request('/bookings', { method: 'POST', body: { ...input, serviceType: 'other' } })).status, 400);
    assert.equal((await request('/bookings', { method: 'POST', body: { ...input, expectedRatePerAcre: 0 } })).status, 400);
    assert.equal((await request('/bookings', { method: 'POST', body: { ...input, expectedRatePerAcre: '500' } })).status, 400);
    assert.equal((await request('/bookings', { method: 'POST', body: { ...input,
      location: { ...input.location, latitude: 100 } } })).status, 400);
    assert.equal(calls.length, 0, 'Invalid requests must not reach the service');
    assert.equal((await request('/bookings', { method: 'POST', body: input })).status, 201);
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), { actorId: farmerId, key: 'test-key', input });
    assert.equal((await request('/bookings', { method: 'POST', body: input, key: 'conflict' })).status, 409);
    const quoted = await request('/bookings', { method: 'POST', body: { ...input, serviceType: 'drone', expectedRatePerAcre: 500 } });
    assert.equal(quoted.status, 201);
    assert.equal(calls.at(-1).input.expectedRatePerAcre, 500);
    assert.equal((await request('/operator-profile', { method: 'PUT',
      body: { available: true, serviceRates: { drone: 500, petrolPump: 800 } } })).status, 200);
    for (const serviceRates of [{ drone: -1 }, { drone: 500, other: 800 }, null]) {
      assert.equal((await request('/operator-profile', { method: 'PUT', body: { available: true, serviceRates } })).status, 400);
    }
    const slots = await request('/operators/' + operatorId + '/slots?date=2030-01-10');
    assert.deepEqual(await slots.json(), { id: operatorId, date: '2030-01-10', slots: [] });
    const cancelled = await request('/bookings/' + operatorId + '/cancel', { method: 'POST' });
    assert.deepEqual(await cancelled.json(), { id: operatorId, actorId: farmerId });
    for (const status of ['accepted', 'declined']) {
      const response = await request('/bookings/' + operatorId + '/respond', { method: 'POST', body: { status } });
      assert.equal(response.status, 201);
      assert.deepEqual(await response.json(), { id: operatorId, actorId: farmerId, status });
    }
    assert.equal((await request('/bookings/' + operatorId + '/respond', {
      method: 'POST', body: { status: 'confirmed' },
    })).status, 400);
    assert.equal((await request('/bookings/' + operatorId + '/respond', {
      method: 'POST', body: { status: 'accepted' }, auth: null,
    })).status, 401);
    assert.equal((await request('/bookings/not-a-uuid/cancel', { method: 'POST' })).status, 400);
  } finally {
    await app.close();
  }
});
