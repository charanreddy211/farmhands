/*
 * Runtime tests for the real mobile recovery modules.
 *
 * The project does not ship a browser-only test runner, so this script uses
 * TypeScript's transpiler to load the three production modules in Node and
 * supplies deterministic AsyncStorage, NetInfo, and fetch doubles.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const buildDir = fs.mkdtempSync(path.join(root, 'scripts/.offline-test-'));
const sourceFiles = ['api/network.ts', 'api/http.ts', 'api/offline-mutation-queue.ts'];

function transpileProductionModules() {
  for (const relative of sourceFiles) {
    const inputPath = path.join(root, relative);
    const outputPath = path.join(buildDir, relative.replace(/\.ts$/, '.js'));
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const result = ts.transpileModule(fs.readFileSync(inputPath, 'utf8'), {
      fileName: inputPath,
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        moduleResolution: ts.ModuleResolutionKind.Node10,
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
        jsx: ts.JsxEmit.ReactNative,
      },
    });
    fs.writeFileSync(outputPath, result.outputText, 'utf8');
  }
}

let storedValue = null;
let storageWrites = 0;
let netInfoState = { isConnected: true, isInternetReachable: true };

const storage = {
  async getItem() { return storedValue; },
  async setItem(_key, value) { storedValue = value; storageWrites += 1; },
  async removeItem() { storedValue = null; },
};

const netInfo = {
  addEventListener(listener) {
    listener(netInfoState);
    return () => undefined;
  },
  async fetch() { return netInfoState; },
};

function mockModule(moduleName, exports) {
  const modulePath = require.resolve(moduleName, { paths: [root] });
  require.cache[modulePath] = {
    id: modulePath,
    filename: modulePath,
    loaded: true,
    exports,
  };
}

function clearProductionModules() {
  for (const relative of sourceFiles) {
    const compiledPath = path.join(buildDir, relative.replace(/\.ts$/, '.js'));
    delete require.cache[compiledPath];
  }
}

async function loadModules() {
  clearProductionModules();
  mockModule('@react-native-async-storage/async-storage', { __esModule: true, default: storage });
  mockModule('@react-native-community/netinfo', { __esModule: true, default: netInfo });
  const network = require(path.join(buildDir, 'api/network.js'));
  const http = require(path.join(buildDir, 'api/http.js'));
  const queue = require(path.join(buildDir, 'api/offline-mutation-queue.js'));
  return { network, http, queue };
}

async function setOnline(network, isOnline) {
  netInfoState = { isConnected: isOnline, isInternetReachable: isOnline };
  await network.refreshNetworkStatus();
}

async function expectPending(queue, action) {
  await assert.rejects(action, (error) => error?.name === 'PendingMutationError');
}

async function run() {
  transpileProductionModules();
  const { network, http, queue } = await loadModules();
  const key = (name) => `offline-test-${name}`;

  storedValue = null;
  storageWrites = 0;
  await setOnline(network, false);

  let actionCalls = 0;
  const offlineAction = async () => {
    actionCalls += 1;
    throw new http.ApiError('offline', 'offline', undefined, true);
  };

  await Promise.all([
    expectPending(queue, () => queue.runMutationWithQueue({
      operation: 'test.request.create',
      payload: { role: 'farmer' },
      ownerId: 'farmer-a',
      idempotencyKey: key('same'),
      action: offlineAction,
    })),
    expectPending(queue, () => queue.runMutationWithQueue({
      operation: 'test.request.create',
      payload: { role: 'farmer' },
      ownerId: 'farmer-a',
      idempotencyKey: key('same'),
      action: offlineAction,
    })),
  ]);
  assert.equal(actionCalls, 2, 'each tap may fail at the network boundary');
  assert.equal((await queue.getPendingMutations()).length, 1, 'duplicate offline taps create one queued mutation');

  await expectPending(queue, () => queue.runMutationWithQueue({
    operation: 'test.request.create',
    payload: { role: 'labour' },
    ownerId: 'labour-b',
    idempotencyKey: key('labour'),
    action: offlineAction,
  }));
  assert.equal((await queue.getPendingMutations()).length, 2, 'separate accounts keep separate pending actions');

  await assert.rejects(
    queue.runMutationWithQueue({
      operation: 'test.validation',
      payload: {},
      ownerId: 'farmer-a',
      idempotencyKey: key('invalid'),
      action: async () => { throw new http.ApiError('invalid', 'http', 400, false); },
    }),
    (error) => error?.kind === 'http',
  );
  assert.equal((await queue.getPendingMutations()).length, 2, 'validation errors are not queued for retry');

  const handled = [];
  queue.registerOfflineMutationHandler('test.request.create', async (payload, idempotencyKey) => {
    handled.push({ payload, idempotencyKey });
  });
  await setOnline(network, true);

  const [farmerFlush, labourFlush] = await Promise.all([
    queue.flushPendingMutations({ ownerId: 'farmer-a' }),
    queue.flushPendingMutations({ ownerId: 'labour-b' }),
  ]);
  assert.equal(farmerFlush.completed, 1, 'farmer reconnect flushes its pending write');
  assert.equal(labourFlush.completed, 1, 'labour reconnect flushes its pending write independently');
  assert.equal((await queue.getPendingMutations()).length, 0, 'successful reconnect flush clears both accounts');
  assert.deepEqual(handled.map((item) => item.payload), [{ role: 'farmer' }, { role: 'labour' }]);

  storedValue = null;
  const retryQueue = await loadModules();
  await setOnline(retryQueue.network, false);
  await expectPending(retryQueue.queue, () => retryQueue.queue.runMutationWithQueue({
    operation: 'test.retry',
    payload: { attempt: 1 },
    ownerId: 'tractor-c',
    idempotencyKey: key('retry'),
    action: async () => { throw new retryQueue.http.ApiError('timeout', 'timeout', undefined, true); },
  }));
  await setOnline(retryQueue.network, true);
  let retryAttempts = 0;
  retryQueue.queue.registerOfflineMutationHandler('test.retry', async () => {
    retryAttempts += 1;
    if (retryAttempts === 1) throw new retryQueue.http.ApiError('server', 'server', 503, true);
  });
  const retryResult = await retryQueue.queue.flushPendingMutations({ ownerId: 'tractor-c' });
  assert.equal(retryResult.pending, 1, 'temporary reconnect failure remains pending');
  const replayResult = await retryQueue.queue.flushPendingMutations({ ownerId: 'tractor-c' });
  assert.equal(replayResult.completed, 1, 'the next reconnect retry completes the write');
  assert.equal(retryAttempts, 2);

  let fetchCalls = 0;
  const originalFetch = global.fetch;
  global.fetch = async () => {
    fetchCalls += 1;
    return fetchCalls < 3 ? new Response('', { status: 503 }) : new Response('{"ok":true}', { status: 200 });
  };
  const readResponse = await retryQueue.http.fetchWithTimeout('https://farmhands.test/read', { method: 'GET' }, 1000);
  assert.equal(fetchCalls, 3, 'read requests retry with bounded backoff');
  assert.equal(readResponse.status, 200);

  fetchCalls = 0;
  global.fetch = async () => {
    fetchCalls += 1;
    return new Response('busy', { status: 503 });
  };
  const writeResponse = await retryQueue.http.fetchWithTimeout('https://farmhands.test/write', { method: 'POST' }, 1000);
  assert.equal(fetchCalls, 1, 'writes are not automatically retried');
  assert.equal(writeResponse.status, 503);

  let sessionExpired = 0;
  retryQueue.http.setApiAuthToken('test-token');
  retryQueue.http.setUnauthorizedHandler(() => { sessionExpired += 1; });
  global.fetch = async () => new Response('{"message":"expired"}', { status: 401, headers: { 'x-request-id': 'offline-test-401' } });
  const unauthorizedResponse = await retryQueue.http.fetchWithTimeout('https://farmhands.test/session', { method: 'GET' }, 1000);
  await assert.rejects(
    retryQueue.http.readResponse(unauthorizedResponse),
    (error) => error?.kind === 'unauthorized' && error?.requestId === 'offline-test-401',
  );
  assert.equal(sessionExpired, 1, 'expired sessions notify the app once');
  global.fetch = originalFetch;

  assert.ok(storageWrites >= 5, 'queue state is durably persisted');
  console.log('Offline recovery test passed: queueing, dedupe, account isolation, reconnect replay, retry policy, and session expiry.');
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(buildDir, { recursive: true, force: true });
  });
