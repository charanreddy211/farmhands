import type { Booking, Page, RecordItem } from './data';

export type StaffRole = 'admin' | 'support' | 'verifier' | 'analyst';
export type Staff = { id: string; email: string; role: StaffRole };
export type Overview = {
  metrics: { farmers: number; workers: number; drivers: number; bookings: number };
  series: { date: string; registrations: number; bookings: number }[];
  breakdown: { byStatus: Record<string, number>; byService: Record<string, number> };
  queues: { support: number; reports: number };
};
export type Section = Exclude<Page, 'overview' | 'analytics'>;
export type SectionResponse = { items: (RecordItem | Booking)[]; total: number };

type Raw = Record<string, unknown>;
const text = (v: unknown, fallback = '—') => typeof v === 'string' && v.trim() ? v : fallback;
const title = (v: unknown) => text(v).replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
const date = (v: unknown) => {
  const raw = text(v, '');
  const d = new Date(raw.length === 10 ? raw + 'T12:00:00Z' : raw);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
export function normalize(section: Section, row: Raw): RecordItem | Booking {
  if (section === 'bookings') {
    return {
      id: text(row.requestId) + ':' + text(row.workerId),
      farmer: text(row.farmerName, text(row.farmerId)),
      provider: text(row.workerName, text(row.workerId)),
      service: row.serviceType === 'tractor' ? 'Tractor' : 'Farm work',
      date: date(row.startDate), status: row.tractorProgress === 'on_the_way' && row.status === 'confirmed' ? 'On the way' : title(row.status), amount: null,
    };
  }
  if (section === 'users') {
    const roles = Array.isArray(row.roles) ? row.roles.map(r => r === 'labour' ? 'Farm worker' : title(r)) : [];
    if (row.tractorServiceMode) roles.push('Tractor driver');
    return { id: text(row.id), name: [row.firstName, row.lastName].filter(Boolean).join(' ') || 'Unnamed user',
      detail: roles.join(' · ') || 'No role', category: roles.join(', ') || 'No role',
      status: row.onboardingComplete ? 'Active' : 'Pending', date: date(row.createdAt) };
  }
  if (section === 'support' && row.subject) {
    return { id: text(row.id), name: text(row.subject), detail: text(row.message),
      category: 'Support ticket', status: title(row.status), date: date(row.createdAt) };
  }
  if (section === 'reports' && row.reason) {
    return { id: text(row.id), name: title(row.reason), detail: text(row.details, 'No additional details'),
      category: title(row.action), status: title(row.status ?? 'reported'), date: date(row.createdAt) };
  }
  return { id: text(row.id), name: text(row.name), detail: text(row.detail),
    category: text(row.category), status: title(row.status), date: date(row.date) };
}

export function canAccess(role: StaffRole, page: Page): boolean {
  if (role === 'admin') return true;
  if (page === 'overview' || page === 'analytics') return true;
  if (role === 'support') return ['users', 'bookings', 'support', 'reports', 'notifications'].includes(page);
  if (role === 'verifier') return page === 'users';
  return role === 'analyst' && page === 'bookings';
}
