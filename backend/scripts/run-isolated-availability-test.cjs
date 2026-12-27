// Run the availability flow against a disposable local database and API.
const { Client } = require('pg');
const { randomUUID } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { createServer } = require('node:net');
const path = require('node:path');

const host = process.env.DB_HOST || '127.0.0.1';
if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error('Local database required');
const database = 'farmhands_availability_test_' + randomUUID().replace(/-/g, '');
const admin = new Client({ host, port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USERNAME || 'farmhands', password: process.env.DB_PASSWORD || 'farmhands', database: 'postgres' });
const cwd = path.resolve(__dirname, '..');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return port;
}
async function main() {
  await admin.connect();
  let created = false, child;
  let output = '';
  try {
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    const port = await freePort();
    const env = { ...process.env, NODE_ENV: 'development', USE_LOCAL_SERVICES: 'true', DB_HOST: host,
      DB_DATABASE: database, PORT: String(port), FARMHANDS_API_URL: `http://127.0.0.1:${port}/api` };
    child = spawn(process.execPath, ['-r', 'ts-node/register', 'src/main.ts'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const collect = (chunk) => { output = (output + chunk.toString()).slice(-12000); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    let ready = false;
    for (let attempt = 0; attempt < 180 && child.exitCode === null; attempt++) {
      try { await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1000) }); ready = true; break; }
      catch { await delay(500); }
    }
    if (!ready) throw new Error('Isolated API did not start.\n' + output);
    const script = process.argv[2] === 'tractor' ? 'scripts/tractor-hourly-availability-test.cjs' : 'scripts/worker-availability-flow-test.cjs';
    const test = spawnSync(process.execPath, [script], { cwd, env, stdio: 'inherit', timeout: 120000 });
    if (test.error || test.status !== 0) throw new Error('Availability test failed: ' + (test.error?.message || test.status));
  } finally {
    if (child && child.exitCode === null) {
      const stopped = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await stopped;
    }
    if (created) await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
