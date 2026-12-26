// Local, synthetic data only. Never deploy this server or use real credentials.
import { createServer } from 'vite';

const roles = ['admin', 'support', 'verifier', 'analyst'];
const staff = roles.map((role, i) => ({ id: 'staff-' + i, email: role + '@preview.test', role }));
const users = [
  { id: 'u1', firstName: 'Ravi', lastName: 'Kumar', roles: ['farmer'], onboardingComplete: true, createdAt: '2026-12-15' },
  { id: 'u2', firstName: 'Ramu', lastName: 'G', roles: ['labour'], onboardingComplete: true, createdAt: '2026-12-16' },
  { id: 'u3', firstName: 'Mahesh', lastName: 'R', roles: [], tractorServiceMode: 'tractor_driver', onboardingComplete: true, createdAt: '2026-12-17' },
];
const bookings = [
  { requestId: 'b1', workerId: 'u3', farmerId: 'u1', farmerName: 'Ravi Kumar', workerName: 'Mahesh R', serviceType: 'tractor', status: 'confirmed', startDate: '2026-12-18' },
  { requestId: 'b2', workerId: 'u2', farmerId: 'u1', farmerName: 'Ravi Kumar', workerName: 'Ramu G', serviceType: 'labour', status: 'completed', startDate: '2026-12-17' },
];
const support = [{ id: 't1', subject: 'Farm location help', message: 'Please help update the farm pin.', status: 'open', createdAt: '2026-12-18' }];
const reports = [{ id: 'r1', reason: 'no_show', action: 'report', details: 'A sample report.', status: 'pending', createdAt: '2026-12-18' }];
const record = (id, name, detail, category, status) => ({ id, name, detail, category, status, date: '2026-12-18' });
const other = {
  notifications: [record('n1', 'booking_accepted', 'Delivery attempts: 1', 'notification', 'sent')],
  staff: staff.map(s => record(s.id, s.email, 'Staff account', s.role, 'enabled')),
  audit: [],
};
const tokens = new Map();
const access = {
  users: ['admin', 'support', 'verifier'], bookings: ['admin', 'support', 'analyst'],
  support: ['admin', 'support'], reports: ['admin', 'support'],
  notifications: ['admin', 'support'], staff: ['admin'], audit: ['admin'], overview: roles,
};
const reply = (res, code, body) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
};
const plugin = {
  name: 'synthetic-admin-api',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      if (!url.pathname.startsWith('/api/admin/')) return next();
      const [, , , section, id] = url.pathname.split('/');
      let body = {};
      if (req.method === 'POST' || req.method === 'PATCH') {
        try {
          let raw = '';
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 4096) return reply(res, 413, {});
          }
          body = raw ? JSON.parse(raw) : {};
        } catch { return reply(res, 400, {}); }
      }
      if (section === 'login' && req.method === 'POST') {
        const identity = staff.find(s => s.email === body.email);
        if (!identity || body.password !== 'preview-only') return reply(res, 401, {});
        const token = 'synthetic-' + identity.id;
        tokens.set(token, identity);
        return reply(res, 200, { token, staff: identity });
      }
      const identity = tokens.get((req.headers.authorization || '').replace(/^Bearer /, ''));
      if (!identity) return reply(res, 401, {});
      if (section === 'logout' && req.method === 'POST') {
        tokens.delete((req.headers.authorization || '').replace(/^Bearer /, ''));
        return reply(res, 200, { loggedOut: true });
      }
      if (!access[section]?.includes(identity.role)) return reply(res, 403, {});
      if (section === 'overview' && req.method === 'GET') {
        const days = Math.max(1, Math.min(90, Number(url.searchParams.get('days')) || 7));
        const series = Array.from({ length: days }, (_, i) => {
          const date = new Date(Date.UTC(2026, 11, 19 - days + i)).toISOString().slice(0, 10);
          return { date, registrations: (i * 7 + 3) % 18, bookings: (i * 3 + 2) % 10 };
        });
        return reply(res, 200, { metrics: { farmers: 2450, workers: 1180, drivers: 320, bookings: 148 },
          series, breakdown: { byStatus: { confirmed: 80, completed: 56, cancelled: 12 }, byService: { labour: 94, tractor: 54 } },
          queues: { support: support.filter(t => t.status !== 'resolved').length,
            reports: reports.filter(r => ['pending', 'reviewing'].includes(r.status)).length } });
      }
      const lists = { users, bookings, support, reports, ...other };
      if (req.method === 'PATCH' && id && ['support', 'reports', 'staff'].includes(section)) {
        const row = lists[section].find(r => r.id === id);
        if (!row || !body.reason) return reply(res, 400, {});
        if (section === 'staff') {
          if (id === identity.id || !roles.includes(body.role)) return reply(res, 400, {});
          row.category = body.role;
          row.status = body.enabled ? 'enabled' : 'disabled';
        } else row.status = body.status;
        other.audit.unshift(record('audit-' + Date.now(), identity.email, body.reason, section, row.status));
        return reply(res, 200, row);
      }
      if (req.method !== 'GET' || !lists[section]) return reply(res, 404, {});
      let rows = lists[section];
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const status = url.searchParams.get('status');
      const role = url.searchParams.get('role');
      const action = url.searchParams.get('action');
      if (q) rows = rows.filter(r => JSON.stringify(r).toLowerCase().includes(q));
      if (status) rows = rows.filter(r => r.status === status);
      if (role) rows = rows.filter(r => r.roles?.includes(role));
      if (action) rows = rows.filter(r => r.action === action);
      const offset = Number(url.searchParams.get('offset')) || 0;
      const limit = Number(url.searchParams.get('limit')) || 25;
      return reply(res, 200, { items: rows.slice(offset, offset + limit), total: rows.length });
    });
  },
};

process.env.VITE_API_URL = 'http://127.0.0.1:5175/api';
const server = await createServer({ plugins: [plugin], server: { host: '127.0.0.1', port: 5175, strictPort: true } });
await server.listen();
server.printUrls();
console.log('Synthetic preview accounts: admin, support, verifier or analyst @preview.test. Password: preview-only');
