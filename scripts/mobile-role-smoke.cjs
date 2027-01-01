// Isolated mobile-web smoke test. Uses a local fixture API and private Chromium
// contexts; no real accounts, bookings or credentials are sent to a server.
// Run with Chrome installed and `node scripts/mobile-role-smoke.cjs`.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const chrome = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
].find(p => fs.existsSync(p));
if (!chrome) throw new Error('Set CHROME_PATH to a Chromium browser executable.');
const webPort = 8091;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const roles = ['farmer', 'labour', 'tractor', 'sprayer'];
function profile(role) {
  const tractor = role === 'tractor';
  return {
    id: role, phone: String(9000000001 + roles.indexOf(role)),
    firstName: role[0].toUpperCase() + role.slice(1), lastName: 'Test',
    email: null, homeAddress: 'Akloor, Telangana, India', homeAddressMapLink: null,
    homeLatitude: 18.1, homeLongitude: 78.4, profileImageUrl: null,
    roles: [tractor ? 'labour' : role], preferredLanguage: 'en', onboardingComplete: true,
    labourSkills: ['Seed sowing'], labourArea: 'Akloor, Telangana, India',
    labourDailyRate: null, labourTravelRadius: 20, labourLatitude: 18.1, labourLongitude: 78.4,
    labourLocationSet: true, labourAvailable: true, labourAvailableDates: [today],
    labourAvailablePeopleByDate: { [today]: 1 }, labourShift: 'full_day',
    farms: [{ id: 'farm', name: 'Test field', address: 'Akloor, Telangana, India',
      latitude: 18.1, longitude: 78.4, mapLink: null, acres: 5, crop: 'Paddy' }],
    tractorServiceMode: tractor ? 'tractor_driver' : null, tractorOnline: tractor,
    tractorOnlineStartTime: '06:00', tractorOnlineEndTime: '18:00',
    tractorAvailableDates: [today], tractorManualBlocks: [], tractorTravelBufferMinutes: 15,
    tractorInRepair: false, tractorBrand: 'Mahindra', tractorModel: '575 DI',
    tractorHorsepower: '50', tractorAttachments: ['Plough'], tractorRateType: 'hour',
    tractorRate: 500, tractorTravelRadius: 20, tractorLicenceStatus: 'approved',
    tractorIdStatus: 'approved', createdAt: new Date().toISOString(),
  };
}
function fixture(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Idempotency-Key, X-Request-Id');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  const url = new URL(req.url, 'http://localhost');
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch {}
    const route = url.pathname.replace(/^\/api/, '');
    const role = (req.headers.authorization || '').replace('Bearer ', '') || 'farmer';
    let result;
    if (route === '/auth/request-otp') result = { sent: true };
    else if (route === '/auth/verify-otp') {
      const selected = roles[Number(body.phone) - 9000000001];
      if (!selected) { res.statusCode = 400; result = { message: 'Unknown fixture' }; }
      else result = { user: { id: selected, phone: body.phone }, token: selected };
    } else if (/^\/users\/(farmer|labour|tractor|sprayer)$/.test(route)) result = profile(route.split('/').pop());
    else if (route === '/spray/operator-home') result = { profile: { id: 'sprayer', name: 'Spray Test',
      area: 'Akloor, Telangana, India', serviceRadiusKm: 20, ratePerAcre: 500,
      rating: null, reviewCount: 0, equipment: 'Drone', available: true }, bookings: [] };
    else if (route === '/spray/operator-profile') result = null;
    else if (route === '/spray/operators') result = { operators: [] };
    else if (route === '/spray/bookings') result = { bookings: [] };
    else if (route === '/workers') result = { workers: [], total: 0, availableCount: 0, availablePeopleCount: 0, page: 1, pageSize: 20, hasMore: false };
    else if (route === '/requests/options') result = { workTypes: ['Seed sowing'], crops: ['Paddy'], farms: profile(role).farms };
    else if (route.includes('/alerts')) result = [];
    else if (route.startsWith('/groups/')) result = null;
    else if (route.startsWith('/requests/')) result = [];
    else if (route.startsWith('/workers/')) result = [];
    else result = {};
    res.end(JSON.stringify(result));
  });
}
const server = http.createServer(fixture);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 90000) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { const value = await fn(); if (value) return value; } catch (e) { last = e; }
    await sleep(250);
  }
  throw new Error('Timed out waiting for browser or app state' + (last ? ': ' + last.message : ''));
}
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const pending = new Map();
    let id = 0;
    ws.onerror = reject;
    ws.onopen = () => resolve({
      send(method, params = {}, sessionId) {
        return new Promise((yes, no) => {
          const key = ++id;
          pending.set(key, { yes, no });
          ws.send(JSON.stringify({ id: key, method, params, ...(sessionId ? { sessionId } : {}) }));
        });
      },
      close() { ws.close(); },
    });
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      const item = pending.get(msg.id);
      if (!item) return;
      pending.delete(msg.id);
      if (msg.error) item.no(new Error(msg.error.message)); else item.yes(msg.result);
    };
  });
}
async function main() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'farmhands-mobile-smoke-'));
  let expo, browser, cdp;
  let logs = '';
  try {
    await new Promise((yes, no) => { server.once('error', no); server.listen(3101, '127.0.0.1', yes); });
    expo = spawn(process.execPath, [require.resolve('expo/bin/cli'), 'start', '--web', '--localhost', '--port', String(webPort)], {
      cwd: root, windowsHide: true, env: { ...process.env, EXPO_NO_TELEMETRY: '1', CI: '1',
        EXPO_PUBLIC_API_URL: 'http://127.0.0.1:3101/api' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const stream of [expo.stdout, expo.stderr]) stream.on('data', b => { logs = (logs + b).slice(-12000); });
    await until(async () => (await fetch('http://127.0.0.1:' + webPort)).ok, 120000);
    browser = spawn(chrome, ['--headless=new', '--incognito', '--disable-gpu', '--no-first-run',
      '--no-default-browser-check', '--remote-debugging-port=0', '--user-data-dir=' + temp, 'about:blank'],
      { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    browser.stderr.on('data', b => { logs = (logs + b).slice(-12000); });
    browser.on('error', error => { logs += '\\nBrowser launch: ' + error.message; });
    const portFile = path.join(temp, 'DevToolsActivePort');
    await until(() => fs.existsSync(portFile) || browser.exitCode !== null, 30000);
    if (!fs.existsSync(portFile)) throw new Error('Browser exited: ' + browser.exitCode);
    const [port, wsPath] = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
    cdp = await connect('ws://127.0.0.1:' + port + wsPath);
    for (const width of [320, 390]) for (const role of roles) {
      const { browserContextId } = await cdp.send('Target.createBrowserContext');
      try {
        const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId });
        const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
        const send = (method, params) => cdp.send(method, params, sessionId);
        const evaluate = async expression => {
          const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
          if (out.exceptionDetails) throw new Error(out.exceptionDetails.text);
          return out.result.value;
        };
        const click = async label => {
          const ok = await evaluate(`(() => {
            const label = ${JSON.stringify(label)};
            const candidates = [...document.querySelectorAll('[role="tab"],[role="button"],button,[data-testid]')];
            const el = candidates.find(e => (e.getAttribute('aria-label') === label || e.textContent.trim() === label) && e.getClientRects().length);
            if (!el) return false; el.click(); return true;
          })()`);
          if (!ok) throw new Error('Missing control: ' + label);
        };
        const fill = async (selector, value) => {
          const focused = await evaluate(`(() => {const el=document.querySelector(${JSON.stringify(selector)}); if(!el)return false; el.focus(); return true})()`);
          if (!focused) throw new Error('Missing input ' + selector);
          await send('Input.insertText', { text: value });
        };
        await send('Page.enable');
        await send('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile: true });
        await send('Page.navigate', { url: 'http://127.0.0.1:' + webPort });
        await until(() => evaluate('!!document.querySelector(\'[data-testid="auth-phone"]\')'), 120000);
        await fill('[data-testid="auth-phone"]', profile(role).phone);
        await click('Continue');
        await until(() => evaluate('!!document.querySelector(\'[data-testid="auth-otp-1"]\')'));
        for (let i = 1; i <= 6; i++) await fill('[data-testid="auth-otp-' + i + '"]', '1');
        await click('Verify');
        const expected = role === 'farmer' ? 'Find' : 'Ready to work?';
        await until(() => evaluate(`document.body.innerText.includes(${JSON.stringify(expected)})`), 60000);
        if (role === 'farmer') {
          for (const service of ['Tractors', 'Spraying', 'Farm workers']) {
            try {
              await until(async () => { try { await click(service); return true; } catch { return false; } }, 20000);
            } catch (error) {
              throw new Error('Missing service ' + service + ': ' + await evaluate('document.body.innerText.slice(0, 700)'), { cause: error });
            }
            const heading = { Tractors: 'Find tractors', Spraying: 'Find spray operators', 'Farm workers': 'Find workers' }[service];
            await until(() => evaluate(`document.body.textContent.includes(${JSON.stringify(heading)})`), 15000);
            console.log('PASS', role, service, width + 'px');
          }
        }
        const labels = role === 'farmer' ? ['Bookings', 'Updates', 'Profile'] : ['Requests', 'Bookings', 'Profile', 'Home'];
        for (const label of labels) {
          try {
            await until(() => evaluate(`[...document.querySelectorAll('[role="tab"],[role="button"],button')].some(e => (e.getAttribute('aria-label') === ${JSON.stringify(label)} || e.textContent.trim() === ${JSON.stringify(label)}) && e.getClientRects().length)`), 15000);
          } catch (error) {
            throw new Error(role + ' missing ' + label + '; screen: ' + await evaluate('document.body.innerText.slice(0, 500)'), { cause: error });
          }
          await click(label);
          await sleep(500);
          const metrics = await evaluate(`({width:document.documentElement.clientWidth, scroll:document.documentElement.scrollWidth, text:document.body.innerText.slice(0,100)})`);
          assert.ok(metrics.scroll <= metrics.width + 2, role + ' horizontal overflow on ' + label + ': ' + JSON.stringify(metrics));
          console.log('PASS', role, label, metrics.width + 'px');
        }
      } finally { await cdp.send('Target.disposeBrowserContext', { browserContextId }); }
    }
  } catch (error) {
    console.error(logs.slice(-2500));
    throw error;
  } finally {
    cdp?.close(); browser?.kill(); expo?.kill(); server.close();
    // Only remove the exact temporary directory created for this run.
    if (path.dirname(temp) === os.tmpdir() && path.basename(temp).startsWith('farmhands-mobile-smoke-')) {
      try { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
    }
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
