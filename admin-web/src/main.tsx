import { useEffect, useRef, useState, type RefObject } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowRight, BarChart3, Bell, CalendarDays,
  CheckCircle2, ChevronDown, ChevronRight, ClipboardList,
  FileClock, Filter, Headphones, LayoutDashboard, LogOut,
  Menu, Search, ShieldAlert, ShieldCheck, Sprout,
  Tractor, UserPlus, Users, UsersRound, Wheat, X, type LucideIcon,
} from 'lucide-react';
import { rupees, type Booking, type Page, type Period, type RecordItem } from './data';
import { adminApi, canAccess, type Overview, type Section, type Staff } from './admin-api';
import { ApiError, setAccessToken } from './api';
import './styles.css';

const pages: Record<Page, { label: string; icon: LucideIcon; description: string }> = {
  overview: { label: 'Overview', icon: LayoutDashboard, description: 'Your Farmhands platform at a glance.' },
  users: { label: 'Users', icon: UsersRound, description: 'Find farmers, farm workers and tractor drivers.' },
  bookings: { label: 'Bookings', icon: CalendarDays, description: 'Monitor requests and booking progress.' },
  support: { label: 'Support tickets', icon: Headphones, description: 'Manage questions from farmers and workers.' },
  reports: { label: 'Reports', icon: ShieldAlert, description: 'Review safety and account reports.' },
  notifications: { label: 'Notifications', icon: Bell, description: 'Inspect notification delivery status and attempts.' },
  analytics: { label: 'Analytics', icon: BarChart3, description: 'Explore marketplace activity and demand.' },
  staff: { label: 'Staff access', icon: ShieldCheck, description: 'Review staff roles and permissions.' },
  audit: { label: 'Audit log', icon: FileClock, description: 'Review recorded administrative actions.' },
};
const navigation: Array<{ title: string; items: Page[] }> = [
  { title: 'Workspace', items: ['overview', 'users', 'bookings'] },
  { title: 'Operations', items: ['support', 'reports', 'notifications'] },
  { title: 'Management', items: ['analytics', 'staff', 'audit'] },
];
const periods: Period[] = ['7 days', '30 days', '90 days'];

function useDialogFocus<T extends HTMLElement = HTMLDivElement>(open: boolean): RefObject<T> {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open || !ref.current) return;
    const previous = document.activeElement as HTMLElement | null;
    const container = ref.current;
    const selector = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]';
    const first = container.querySelector<HTMLElement>('[autofocus], input, textarea, button');
    first?.focus();
    const trap = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = Array.from(container.querySelectorAll<HTMLElement>(selector));
      if (!items.length) { event.preventDefault(); return; }
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
    };
    document.addEventListener('keydown', trap);
    return () => { document.removeEventListener('keydown', trap); previous?.focus(); };
  }, [open]);
  return ref;
}

function Brand() {
  return <div className="brand"><div className="brand-mark"><Sprout size={25} strokeWidth={2.4} /></div>
    <div><strong>Farmhands</strong><span>Admin console</span></div></div>;
}
function Status({ value }: { value: string }) {
  const tone = ['Active', 'Approved', 'Confirmed', 'Completed', 'Sent', 'Recorded', 'Enabled', 'Resolved'].includes(value) ? 'green'
    : ['Pending', 'Open', 'Retrying', 'On the way', 'In progress'].includes(value) ? 'amber'
      : ['Rejected', 'Cancelled', 'Suspended', 'Disabled', 'Failed'].includes(value) ? 'red' : 'blue';
  return <span className={'status inline-flex items-center ' + tone}><i />{value}</span>;
}
function Avatar({ name, variant = 0 }: { name: string; variant?: number }) {
  return <span className={'avatar avatar-' + variant % 4}>{name.split(' ').slice(0, 2).map((part) => part[0]).join('')}</span>;
}
function PeriodPicker({ period, onChange }: { period: Period; onChange: (period: Period) => void }) {
  return <label className="period-picker"><CalendarDays size={16} /><select aria-label="Date range" value={period} onChange={(event) => onChange(event.target.value as Period)}>
    {periods.map((option) => <option key={option} value={option}>Last {option}</option>)}</select><ChevronDown size={14} /></label>;
}

function LiveChart({ overview }: { overview: Overview }) {
  const series = overview.series;
  const [point, setPoint] = useState<number | null>(null);
  if (!series.length) return <div className="empty"><strong>No activity in this period</strong></div>;
  const max = Math.max(4, Math.ceil(Math.max(...series.flatMap(p => [p.registrations, p.bookings])) / 4) * 4);
  const x = (i: number) => 12 + i * 576 / Math.max(1, series.length - 1);
  const y = (n: number) => 170 - n / max * 160;
  const line = (key: 'registrations' | 'bookings') => series.reduce((path, p, i) => {
    if (!i) return 'M ' + x(i) + ' ' + y(p[key]);
    const mid = (x(i - 1) + x(i)) / 2;
    return path + ' C ' + mid + ' ' + y(series[i - 1][key]) + ', ' + mid + ' ' + y(p[key]) + ', ' + x(i) + ' ' + y(p[key]);
  }, '');
  const registrations = line('registrations');
  const label = (date: string) => new Date(date.slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const active = point !== null ? series[Math.min(point, series.length - 1)] : null;
  const ticks = Array.from(new Set(Array.from({ length: Math.min(5, series.length) }, (_, i) =>
    Math.round(i * (series.length - 1) / Math.max(1, Math.min(5, series.length) - 1)))));
  return <><div className="chart">
    <div className="chart-axis">{[4, 3, 2, 1, 0].map(n => <span key={n}>{max * n / 4}</span>)}</div>
    <div className="chart-body" onPointerMove={event => {
      const rect = event.currentTarget.getBoundingClientRect();
      setPoint(Math.max(0, Math.min(series.length - 1, Math.round((event.clientX - rect.left) / rect.width * (series.length - 1)))));
    }} onPointerLeave={() => setPoint(null)}><div className="grid-lines"><i /><i /><i /><i /><i /></div>
      <svg viewBox="0 0 600 180" preserveAspectRatio="none" role="img" aria-label="Registrations and bookings by day">
        <defs><linearGradient id="live-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2f6bff" stopOpacity=".22" /><stop offset="100%" stopColor="#2f6bff" stopOpacity=".015" /></linearGradient></defs>
        <path d={registrations + ' L ' + x(series.length - 1) + ' 170 L 12 170 Z'} fill="url(#live-fill)" />
        <path d={line('bookings')} fill="none" stroke="#20a99a" strokeWidth="2.5" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />
        <path className="chart-line" d={registrations} pathLength="1000" fill="none" stroke="#2f6bff" strokeWidth="3" vectorEffect="non-scaling-stroke" />
        {active && point !== null && <g>
          <line x1={x(Math.min(point, series.length - 1))} x2={x(Math.min(point, series.length - 1))} y1="0" y2="170" stroke="#7694cb" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          <circle cx={x(Math.min(point, series.length - 1))} cy={y(active.registrations)} r="4" fill="#2f6bff" />
          <circle cx={x(Math.min(point, series.length - 1))} cy={y(active.bookings)} r="4" fill="#20a99a" />
        </g>}
      </svg>
      {active && <div className="chart-tooltip" style={{ left: Math.max(0, Math.min(70, (point ?? 0) / Math.max(1, series.length - 1) * 100)) + '%' }}>
        <strong>{label(active.date)}</strong><span>Registrations {active.registrations}</span><span>Bookings {active.bookings}</span>
      </div>}
      <div className="chart-labels">{ticks.map(i => <span key={i}>{label(series[i].date)}</span>)}</div>
    </div>
  </div><details className="chart-data"><summary>View daily data</summary><div className="table-scroll"><table>
    <thead><tr><th>Date</th><th>Registrations</th><th>Bookings</th></tr></thead>
    <tbody>{series.map(p => <tr key={p.date}><td>{label(p.date)}</td><td>{p.registrations}</td><td>{p.bookings}</td></tr>)}</tbody>
  </table></div></details></>;
}

function StaffLogin({ onLogin }: { onLogin: (staff: Staff) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [setup, setSetup] = useState(false);
  const [setupStatus, setSetupStatus] = useState<{ enabled: boolean; keyRequired: boolean } | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void adminApi.setupStatus().then(status => { if (active) setSetupStatus(status); }).catch(() => {});
    return () => { active = false; };
  }, []);
  function switchMode(next: boolean) {
    setSetup(next); setError(''); setNotice(''); setPassword(''); setConfirmPassword(''); setSetupKey('');
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (setup && password !== confirmPassword) { setError('Passwords do not match.'); return; }
    setBusy(true); setError('');
    try {
      if (setup) {
        await adminApi.setup(email.trim(), password, setupStatus?.keyRequired ? setupKey : undefined);
        setSetupStatus(null); setSetup(false); setConfirmPassword(''); setSetupKey('');
        try { onLogin(await adminApi.login(email.trim(), password)); }
        catch { setPassword(''); setNotice('Admin account created. Sign in with your new password.'); }
      } else onLogin(await adminApi.login(email.trim(), password));
    }
    catch (e) { setError(e instanceof ApiError && e.status === 401 ? 'Email or password is incorrect.' : e instanceof Error ? e.message : 'Sign in failed.'); }
    finally { setBusy(false); }
  }
  return <div className="login-page"><form className="login-card" onSubmit={submit}><Brand />
    <div className="login-icon"><ShieldCheck size={26} /></div><h1>{setup ? 'Create first admin' : 'Staff sign in'}</h1>
    <p>{setup ? 'Set up the first Farmhands admin account.' : 'Sign in to the Farmhands operations console.'}</p>
    <label>Work email<input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@farmhands.in" /></label>
    <label>Password<input type="password" autoComplete={setup ? 'new-password' : 'current-password'} minLength={setup ? 14 : undefined} maxLength={128} required value={password} onChange={e => setPassword(e.target.value)} /></label>
    {setup && <><small className="field-hint">Use 14–128 characters.</small>
      <label>Confirm password<input type="password" autoComplete="new-password" required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} /></label>
      {setupStatus?.keyRequired && <label>Private setup key<input type="password" autoComplete="off" required maxLength={512} value={setupKey} onChange={e => setSetupKey(e.target.value)} /></label>}
    </>}
    {error && <p role="alert" className="error-message">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <button className="primary full" disabled={busy}>{busy ? 'Please wait…' : setup ? 'Create admin account' : 'Sign in'} <ArrowRight size={17} /></button>
    {(setup || setupStatus?.enabled) && <button type="button" className="setup-link" disabled={busy} onClick={() => switchMode(!setup)}>{setup ? 'Back to sign in' : 'Create first admin account'}</button>}
    <small>{setup ? 'Available only until the first staff account is created.' : 'Access is limited to authorized staff.'}</small>
  </form></div>;
}

function CreateStaffDialog({ onClose, onCreated, onExpired }: { onClose: () => void; onCreated: () => void; onExpired: () => void }) {
  const ref = useDialogFocus<HTMLFormElement>(true);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Staff['role']>('support');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [busy, onClose]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true); setError('');
    try { await adminApi.createStaff(email.trim(), password, role); onCreated(); }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) onExpired();
      else setError(e instanceof Error ? e.message : 'Could not create the staff account.');
    } finally { setBusy(false); }
  }
  return <div className="overlay" onMouseDown={() => { if (!busy) onClose(); }}>
    <form ref={ref} className="staff-create-dialog" role="dialog" aria-modal="true" aria-labelledby="create-staff-title" onSubmit={submit} onMouseDown={e => e.stopPropagation()}>
      <div className="drawer-head"><div className="eyebrow"><UserPlus size={15} /> STAFF ACCESS</div>
        <button type="button" className="icon-button" aria-label="Close add staff" disabled={busy} onClick={onClose}><X size={18} /></button></div>
      <h2 id="create-staff-title">Add staff account</h2><p>Create a login for an authorized team member.</p>
      <label>Work email<input type="email" autoComplete="off" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)} placeholder="name@farmhands.in" /></label>
      <label>Role<select value={role} onChange={e => setRole(e.target.value as Staff['role'])}>
        <option value="support">Support</option><option value="analyst">Analyst</option><option value="admin">Admin</option>
      </select></label>
      <small>{role === 'admin' ? 'Full access, including staff management.' : role === 'analyst' ? 'Analytics and booking access.' : 'Users, bookings, support, reports and notifications.'}</small>
      <label>Initial password<input type="password" autoComplete="new-password" required minLength={14} maxLength={128} value={password} onChange={e => setPassword(e.target.value)} /></label>
      <label>Confirm password<input type="password" autoComplete="new-password" required maxLength={128} value={confirm} onChange={e => setConfirm(e.target.value)} /></label>
      <small>Use 14–128 characters. Share the password securely with the staff member.</small>
      {error && <p className="error-message" role="alert">{error}</p>}
      <button className="primary full" disabled={busy}>{busy ? 'Creating…' : 'Create staff account'}</button>
      <button type="button" className="outline-button full" disabled={busy} onClick={onClose}>Cancel</button>
    </form>
  </div>;
}

function BookingBreakdown({ overview }: { overview: Overview }) {
  const colors = ['#3269e8', '#20a99a', '#e2a54b', '#8b74d6'];
  const statuses = Object.entries(overview.breakdown.byStatus).sort((a, b) => b[1] - a[1]);
  const services = Object.entries(overview.breakdown.byService).sort((a, b) => b[1] - a[1]);
  const total = statuses.reduce((sum, [, value]) => sum + value, 0);
  let offset = 0;
  const segments = statuses.map(([, value], i) => {
    const start = offset;
    offset += total ? value / total * 100 : 0;
    return colors[i % colors.length] + ' ' + start + '% ' + offset + '%';
  });
  const label = (value: string) => value.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());
  return <div className="breakdown-grid">
    <section className="panel breakdown-panel"><h2>Booking status</h2><p>Bookings created in the selected period</p>
      <div className="donut-content"><div className="donut" role="img" aria-label={'Booking statuses, ' + total + ' total'}
        style={{ background: segments.length ? 'conic-gradient(' + segments.join(', ') + ')' : '#e4ebf5' }}>
        <div><strong>{total.toLocaleString('en-IN')}</strong><span>Bookings</span></div>
      </div><div className="breakdown-legend">{statuses.length ? statuses.map(([status, count], i) => <div key={status}>
        <i style={{ background: colors[i % colors.length] }} /><span>{label(status)}</span><strong>{count.toLocaleString('en-IN')}</strong>
      </div>) : <span>No bookings in this period.</span>}</div></div>
    </section>
    <section className="panel breakdown-panel"><h2>Service mix</h2><p>Farm work and tractor bookings</p>
      <div className="service-bars">{services.length ? services.map(([service, count], i) => <div key={service}>
        <div className="flex items-center justify-between gap-2"><span>{service === 'labour' ? 'Farm work' : label(service)}</span><strong>{count.toLocaleString('en-IN')}</strong></div>
        <div className="bar-track"><i style={{ width: (total ? count / total * 100 : 0) + '%', background: colors[i % colors.length] }} /></div>
      </div>) : <span>No services in this period.</span>}</div>
    </section>
  </div>;
}

function App() {
  const [staff, setStaff] = useState<Staff | null>(null);
  const [page, setPage] = useState<Page>('overview');
  const [period, setPeriod] = useState<Period>('7 days');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [items, setItems] = useState<(RecordItem | Booking)[]>([]);
  const [recent, setRecent] = useState<Booking[] | null>(null);
  const [recentError, setRecentError] = useState(false);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('All');
  const [selected, setSelected] = useState<RecordItem | Booking | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [createStaffOpen, setCreateStaffOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [staffRole, setStaffRole] = useState<Staff['role']>('support');
  const [staffEnabled, setStaffEnabled] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const searchDialogRef = useDialogFocus(searchOpen);
  const drawerRef = useDialogFocus(Boolean(selected));
  const section = page !== 'overview' && page !== 'analytics' ? page : null;

  function navigate(next: Page) {
    setCreateStaffOpen(false);
    setPage(next); setQuery(''); setFilter('All'); setOffset(0); setSelected(null);
    setSearchOpen(false); setProfileOpen(false); setMenuOpen(false); setReason(''); setError('');
    window.scrollTo(0, 0);
  }
  function handleError(e: unknown) {
    if (e instanceof ApiError && e.status === 401) {
      setAccessAfterExpiry(); return;
    }
    setError(e instanceof Error ? e.message : 'Unable to load this view.');
  }
  function setAccessAfterExpiry() {
    setAccessToken(null);
    setStaff(null); setOverview(null); setItems([]); setSelected(null); navigate('overview');
  }
  useEffect(() => {
    if (!staff) return;
    let current = true;
    setLoading(true); setError('');
    const timer = window.setTimeout(async () => {
      try {
        if (page === 'overview' || page === 'analytics') {
          const result = await adminApi.overview(parseInt(period, 10));
          if (current) setOverview(result);
        } else if (section) {
          const result = await adminApi.section(section, query, filter, offset);
          if (current) { setItems(result.items); setTotal(result.total); }
        }
      } catch (e) { if (current) handleError(e); }
      finally { if (current) setLoading(false); }
    }, query ? 250 : 0);
    return () => { current = false; window.clearTimeout(timer); };
  }, [staff, page, period, query, filter, offset, refresh, section]);
  useEffect(() => {
    if (!staff || page !== 'overview' || !canAccess(staff.role, 'bookings')) return;
    let current = true;
    setRecent(null); setRecentError(false);
    adminApi.section('bookings', '', 'All', 0)
      .then(result => { if (current) setRecent((result.items as Booking[]).slice(0, 5)); })
      .catch(() => { if (current) setRecentError(true); });
    return () => { current = false; };
  }, [staff, page, refresh]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (staff && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchText(''); setSearchOpen(true); }
      if (event.key === 'Escape') { setSearchOpen(false); setSelected(null); setProfileOpen(false); setMenuOpen(false); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [staff]);
  useEffect(() => {
    setReason(''); setDecisionError('');
    if (page === 'staff' && selected && 'name' in selected) {
      const role = selected.category.toLowerCase();
      if (['admin', 'support', 'verifier', 'analyst'].includes(role)) setStaffRole(role as Staff['role']);
      setStaffEnabled(selected.status.toLowerCase() === 'enabled');
    }
  }, [selected?.id, page]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  async function signOut() {
    try { await adminApi.logout(); } catch { /* local access is cleared even when the server is unavailable */ }
    setAccessAfterExpiry();
  }
  async function decide(status: string) {
    if (!section || !selected || !reason.trim()) return;
    setSaving(true); setDecisionError('');
    try {
      await adminApi.decide(section, selected.id, status, reason.trim());
      setSelected(null); setReason(''); setRefresh(v => v + 1); setNotice('Decision saved.');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAccessAfterExpiry();
      else setDecisionError(e instanceof Error ? e.message : 'Decision could not be saved.');
    }
    finally { setSaving(false); }
  }
  async function saveStaffAccess() {
    if (!selected || !reason.trim()) return;
    setSaving(true); setDecisionError('');
    try {
      await adminApi.updateStaff(selected.id, staffRole, staffEnabled, reason.trim());
      setSelected(null); setRefresh(v => v + 1); setNotice('Staff access updated. Existing sessions were revoked.');
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAccessAfterExpiry();
      else setDecisionError(e instanceof Error ? e.message : 'Staff access could not be updated.');
    } finally { setSaving(false); }
  }
  if (!staff) return <StaffLogin onLogin={s => { setStaff(s); navigate('overview'); }} />;
  const PageIcon = pages[page].icon;
  const searchPages = (Object.keys(pages) as Page[]).filter(key => canAccess(staff.role, key) && pages[key].label.toLowerCase().includes(searchText.toLowerCase()));
  const metrics: Array<{ title: string; value: number; icon: LucideIcon; tone: string }> = [
    { title: 'Farmers', value: overview?.metrics.farmers ?? 0, icon: Wheat, tone: 'blue' },
    { title: 'Farm workers', value: overview?.metrics.workers ?? 0, icon: Users, tone: 'teal' },
    { title: 'Tractor drivers', value: overview?.metrics.drivers ?? 0, icon: Tractor, tone: 'amber' },
    { title: 'Bookings', value: overview?.metrics.bookings ?? 0, icon: ClipboardList, tone: 'purple' },
  ];
  const queueItems: Array<{ title: string; detail: string; count: number; icon: LucideIcon; tone: string; page: Page }> = [
    { title: 'Support tickets', detail: 'Unresolved customer issues', count: overview?.queues.support ?? 0, icon: Headphones, tone: 'amber', page: 'support' },
    { title: 'Safety reports', detail: 'Reports awaiting action', count: overview?.queues.reports ?? 0, icon: ShieldAlert, tone: 'purple', page: 'reports' },
  ];
  const queue = queueItems.filter(row => canAccess(staff.role, row.page));
  const filters: Partial<Record<Section, string[]>> = {
    users: ['Farmer', 'Farm worker'],
    bookings: ['Confirmed', 'Completed', 'Cancelled'],
    support: ['Open', 'In progress', 'Resolved'],
    reports: ['Report', 'Block'],
    notifications: ['Pending', 'Processing', 'Sent', 'Failed'],
    staff: ['Enabled', 'Disabled'],
    audit: [],
  };
  const transitions: Record<string, string[]> = page === 'support'
    ? { open: ['In progress', 'Resolved'], 'in progress': ['Resolved'] }
    : page === 'reports'
      ? { pending: ['Reviewing', 'Dismissed'], reviewing: ['Resolved', 'Dismissed'] }
      : {};
  const availableActions = selected ? transitions[selected.status.toLowerCase()] ?? [] : [];
  return <div className="app-shell">
    {menuOpen && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
    <aside className={'sidebar ' + (menuOpen ? 'is-open' : '')}><Brand />
      <div className="workspace-label"><span className="workspace-dot" /> Operations workspace</div>
      <nav>{navigation.map(group => {
        const visible = group.items.filter(key => canAccess(staff.role, key));
        return visible.length > 0 && <div className="nav-group" key={group.title}><div className="nav-title">{group.title}</div>
          {visible.map(key => { const Icon = pages[key].icon; return <button key={key} className={'nav-item ' + (page === key ? 'active' : '')} onClick={() => navigate(key)} aria-current={page === key ? 'page' : undefined}><Icon size={19} /><span>{pages[key].label}</span></button>; })}
        </div>;
      })}</nav>
      <div className="sidebar-bottom"><div className="workspace-card"><div className="workspace-icon"><Sprout size={19} /></div><div><strong>Farmhands workspace</strong><span><i /> Staff console</span></div></div></div>
    </aside>
    <div className="main-column"><header className="topbar">
      <button className="icon-button menu-button" aria-label="Open navigation" onClick={() => setMenuOpen(true)}><Menu size={20} /></button>
      <div className="breadcrumb"><span>Workspace</span><ChevronRight size={15} /><strong>{pages[page].label}</strong></div>
      <div className="top-actions"><button className="search-trigger" onClick={() => { setSearchText(''); setSearchOpen(true); }}><Search size={17} /><span>Search pages</span><kbd>Ctrl K</kbd></button>
        {canAccess(staff.role, 'notifications') && <button className="icon-button bell-button" aria-label="Notification delivery" onClick={() => navigate('notifications')}><Bell size={20} /></button>}
        <div className="profile-wrap"><button className="profile-button" onClick={() => setProfileOpen(!profileOpen)} aria-expanded={profileOpen}><Avatar name={staff.email} /><span><strong>{staff.email}</strong><small>{staff.role}</small></span><ChevronDown size={15} /></button>
          {profileOpen && <div className="profile-menu"><button onClick={() => void signOut()}><LogOut size={16} /> Sign out</button></div>}
        </div>
      </div>
    </header>
    <main className="content"><div className="page-heading"><div><div className="eyebrow"><PageIcon size={14} /> {page === 'overview' ? 'PLATFORM DASHBOARD' : 'ADMIN WORKSPACE'}</div>
      <h1>{page === 'overview' ? 'Operations overview' : pages[page].label}</h1><p>{pages[page].description}</p></div>
      {(page === 'overview' || page === 'analytics') && <PeriodPicker period={period} onChange={setPeriod} />}
      {page === 'staff' && staff.role === 'admin' && <button className="primary" onClick={() => setCreateStaffOpen(true)}><UserPlus size={17} /> Add staff</button>}
    </div>
    {error && <div className="error-message" role="alert">{error} <button className="text-link" onClick={() => setRefresh(v => v + 1)}>Retry</button></div>}
    {loading && <div className={overview && !section ? 'refresh-status' : 'loading-state'} role="status">{overview && !section ? 'Updating analytics…' : 'Loading workspace…'}</div>}
    {!error && (page === 'overview' || page === 'analytics') && overview && <>
      {page === 'overview' && <section className="metrics">{metrics.map(({ title, value, icon: Icon, tone }) => <div className="metric-card" key={title}>
        <div className="metric-top"><span className={'tile-icon ' + tone}><Icon size={21} /></span></div><span className="metric-label">{title}</span><strong>{value.toLocaleString('en-IN')}</strong><small className="metric-caption">All time</small>
      </div>)}</section>}
      <div className="insight-grid"><section className="panel activity-panel"><div className="panel-heading"><div><h2>Marketplace activity</h2><p>Daily registrations and bookings</p></div>
        {page === 'overview' && <button className="text-link" onClick={() => navigate('analytics')}>Analytics <ArrowRight size={15} /></button>}</div>
        <div className="legend"><span><i className="legend-blue" /> Registrations</span><span><i className="legend-teal" /> Bookings</span></div><LiveChart overview={overview} />
      </section>
      {page === 'overview' && queue.length > 0 && <section className="panel queue-panel"><div className="panel-heading"><div><h2>Needs attention</h2><p>Review your open work</p></div><span className="queue-total">{queue.reduce((sum, q) => sum + q.count, 0)}</span></div>
        <div className="queue-list">{queue.map(({ title, detail, count, icon: Icon, tone, page: dest }) => <button className="queue-row" key={title} onClick={() => navigate(dest)}>
          <span className={'tile-icon ' + tone}><Icon size={19} /></span><span className="queue-copy"><strong>{title}</strong><small>{detail}</small></span><b>{count}</b><ChevronRight size={16} /></button>)}</div>
        <div className="queue-foot"><ShieldCheck size={15} /> Staff workspace</div>
      </section>}</div>
      {page === 'analytics' && <BookingBreakdown overview={overview} />}
      {page === 'overview' && canAccess(staff.role, 'bookings') && <section className="panel table-panel">
        <div className="panel-heading"><div><h2>Recent bookings</h2><p>Latest confirmed booking records</p></div>
          <button className="outline-button" onClick={() => navigate('bookings')}>View all <ArrowRight size={15} /></button></div>
        {recentError ? <div className="empty">Bookings could not be loaded. <button className="text-link" onClick={() => setRefresh(v => v + 1)}>Retry</button></div>
          : recent === null ? <div className="empty">Loading bookings…</div>
          : recent.length ? <BookingTable items={recent} onSelect={setSelected} /> : <div className="empty">No bookings yet.</div>}
      </section>}
    </>}
    {!loading && !error && section && <section className="panel table-panel"><div className="panel-heading"><div><h2>{pages[section].label}</h2><p>{total.toLocaleString('en-IN')} records</p></div></div>
      <div className="table-tools"><label className="inline-search"><Search size={17} /><input placeholder="Search records" value={query} onChange={e => { setQuery(e.target.value); setOffset(0); }} /></label>
        <label className="period-picker"><Filter size={15} /><select aria-label="Filter records" value={filter} onChange={e => { setFilter(e.target.value); setOffset(0); }}>{['All', ...(filters[section] ?? [])].map(s => <option key={s}>{s}</option>)}</select><ChevronDown size={14} /></label></div>
      {!items.length ? <div className="empty"><Search size={22} /><strong>No matching records</strong><span>Try another search or filter.</span></div>
        : section === 'bookings' ? <BookingTable items={items as Booking[]} onSelect={setSelected} /> : <RecordTable items={items as RecordItem[]} onSelect={setSelected} />}
      <div className="pagination"><span>{total ? offset + 1 : 0}–{Math.min(offset + 25, total)} of {total}</span>
        <button className="outline-button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 25))}>Previous</button>
        <button className="outline-button" disabled={offset + 25 >= total} onClick={() => setOffset(offset + 25)}>Next</button></div>
    </section>}
    <footer className="page-footer flex flex-wrap items-center"><span>Farmhands Admin</span><span>Staff console</span></footer>
    </main></div>
    {createStaffOpen && <CreateStaffDialog onClose={() => setCreateStaffOpen(false)} onExpired={setAccessAfterExpiry}
      onCreated={() => { setCreateStaffOpen(false); setRefresh(v => v + 1); setNotice('Staff account created.'); }} />}
    {searchOpen && <div className="overlay" onMouseDown={() => setSearchOpen(false)}><div ref={searchDialogRef} className="search-dialog" role="dialog" aria-modal="true" aria-label="Search admin pages" onMouseDown={e => e.stopPropagation()}>
      <label className="dialog-search"><Search size={20} /><input autoFocus placeholder="Search admin pages…" value={searchText} onChange={e => setSearchText(e.target.value)} /><button aria-label="Close search" onClick={() => setSearchOpen(false)}><X size={18} /></button></label>
      <div className="search-results">{searchPages.map(key => { const Icon = pages[key].icon; return <button key={key} onClick={() => navigate(key)}><Icon size={18} />{pages[key].label}<ChevronRight size={15} /></button>; })}{!searchPages.length && <p>No pages found.</p>}</div>
    </div></div>}
    {selected && <div className="overlay drawer-overlay" onMouseDown={() => setSelected(null)}><div ref={drawerRef} className="drawer" role="dialog" aria-modal="true" aria-label="Record details" onMouseDown={e => e.stopPropagation()}>
      <div className="drawer-head"><div className="eyebrow">RECORD DETAILS</div><button className="icon-button" aria-label="Close details" onClick={() => setSelected(null)}><X size={19} /></button></div>
      <h2>{'name' in selected ? selected.name : selected.id}</h2><Status value={selected.status} />
      <div className="detail-list"><div><span>Reference</span><strong>{selected.id}</strong></div>
        {'name' in selected ? <><div><span>Category</span><strong>{selected.category}</strong></div><div><span>Details</span><strong>{selected.detail}</strong></div><div><span>Date</span><strong>{selected.date}</strong></div></>
          : <><div><span>Farmer</span><strong>{selected.farmer}</strong></div><div><span>Provider</span><strong>{selected.provider}</strong></div><div><span>Service</span><strong>{selected.service}</strong></div><div><span>Date</span><strong>{selected.date}</strong></div>{selected.amount !== null && <div><span>Agreed value</span><strong>{rupees(selected.amount)}</strong></div>}</>}
      </div>
      {availableActions.length > 0 && <div className="drawer-actions"><label>Decision note<textarea maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Explain this change" /></label>
        {decisionError && <p className="error-message" role="alert">{decisionError}</p>}
        {availableActions.map((action, i) => <button key={action} className={(i === 0 ? 'primary' : 'outline-button') + ' full'} disabled={!reason.trim() || saving} onClick={() => void decide(action)}>
          {i === 0 && <CheckCircle2 size={17} />}{saving ? 'Saving…' : action}</button>)}
        {page === 'reports' && <p className="drawer-note">Reviewing a report does not change the reported account.</p>}
      </div>}
      {page === 'staff' && 'name' in selected && (selected.id === staff.id
        ? <p className="drawer-note">You cannot change your own staff access.</p>
        : <div className="drawer-actions">
          <label>Staff role<select value={staffRole} onChange={e => setStaffRole(e.target.value as Staff['role'])}>
            {(['admin', 'support', 'verifier', 'analyst'] as const).map(role => <option key={role} value={role}>{role}</option>)}
          </select></label>
          <label>Account access<select value={staffEnabled ? 'enabled' : 'disabled'} onChange={e => setStaffEnabled(e.target.value === 'enabled')}>
            <option value="enabled">Enabled</option><option value="disabled">Disabled</option>
          </select></label>
          <label>Reason<textarea maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="Explain this access change" /></label>
          <p className="drawer-note">Saving revokes this staff member’s active sessions.</p>
          {decisionError && <p className="error-message" role="alert">{decisionError}</p>}
          <button className="primary full" disabled={!reason.trim() || saving} onClick={() => void saveStaffAccess()}>{saving ? 'Saving…' : 'Save access'}</button>
        </div>)}
    </div></div>}
    {notice && <div className="toast" role="status"><CheckCircle2 size={17} />{notice}</div>}
  </div>;
}

function BookingTable({ items, onSelect }: { items: Booking[]; onSelect: (item: Booking) => void }) {
  return <div className="table-scroll"><table><thead><tr><th>Booking</th><th>Farmer</th><th>Service</th><th>Date</th><th>Status</th><th><span className="sr-only">Details</span></th></tr></thead>
    <tbody>{items.map((item, index) => <tr key={item.id}><td><button className="table-id" title={item.id} onClick={() => onSelect(item)}>{item.id.split(':')[0].slice(0, 8)}</button></td>
      <td><span className="person"><Avatar name={item.farmer} variant={index} />{item.farmer}</span></td><td>{item.service}</td><td>{item.date}</td><td><Status value={item.status} /></td>
      <td><button className="row-action" aria-label={'Open ' + item.id} onClick={() => onSelect(item)}><ChevronRight size={17} /></button></td></tr>)}</tbody></table></div>;
}
function RecordTable({ items, onSelect }: { items: RecordItem[]; onSelect: (item: RecordItem) => void }) {
  return <div className="table-scroll"><table><thead><tr><th>Name / subject</th><th>Category</th><th>Date</th><th>Status</th><th><span className="sr-only">Details</span></th></tr></thead>
    <tbody>{items.map((item, index) => <tr key={item.id}><td><span className="person"><Avatar name={item.name} variant={index} /><span><button className="table-name" onClick={() => onSelect(item)}>{item.name}</button><small>{item.detail}</small></span></span></td>
      <td>{item.category}</td><td>{item.date}</td><td><Status value={item.status} /></td><td><button className="row-action" aria-label={'Open ' + item.id} onClick={() => onSelect(item)}><ChevronRight size={17} /></button></td></tr>)}</tbody></table></div>;
}
createRoot(document.getElementById('root')!).render(<App />);
