import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

type Page = { limit?: number; offset?: number; q?: string; role?: string; status?: string; action?: string };
type Counts = { users: number; bookings: number; openTickets: number; reports: number };
const number = (v: unknown) => Number(v ?? 0);

const userSql = `SELECT u.id, u."firstName", u."lastName", u.roles, u."onboardingComplete", u."createdAt",
  u."tractorServiceMode" FROM users u`;
const bookingSql = `SELECT b."requestId", b."workerId", b."farmerId", r.title, r."serviceType", b.status,
  b."tractorProgress", b."peopleCount", b."confirmedAt", r."startDate", r."endDate",
  concat_ws(' ', f."firstName", f."lastName") AS "farmerName",
  concat_ws(' ', w."firstName", w."lastName") AS "workerName"
  FROM bookings b JOIN labour_requests r ON r.id = b."requestId"
  LEFT JOIN users f ON f.id = b."farmerId" LEFT JOIN users w ON w.id = b."workerId"`;
const supportSql = `SELECT id, "requesterId", subject, message, status, "createdAt" FROM support_tickets`;
const reportSql = `SELECT r.id, r."reporterId", r."reportedUserId", r.action, r.reason, r.details, r."createdAt",
  coalesce(v.status, 'pending') AS status FROM support_reports r
  LEFT JOIN admin_report_reviews v ON v."reportId" = r.id`;

@Injectable()
export class AdminService {
  constructor(private readonly db: DataSource) {}

  private async page(sql: string, order: string, page: Page, params: unknown[] = []) {
    const limit = page.limit ?? 25;
    const offset = page.offset ?? 0;
    const count = await this.db.query(`SELECT count(*) AS total FROM (${sql}) x`, params);
    const items = await this.db.query(`SELECT * FROM (${sql}) x ORDER BY ${order} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`, [...params, limit, offset]);
    return { items, total: number(count[0].total), limit, offset };
  }

  private filtered(sql: string, order: string, page: Page, search: string, filter?: { expression: string; value?: string }, params: unknown[] = []) {
    const conditions: string[] = [];
    if (page.q?.trim()) {
      params.push(page.q.trim());
      conditions.push(`strpos(lower(${search}), lower($${params.length}::text)) > 0`);
    }
    if (filter?.value) {
      params.push(filter.value);
      conditions.push(filter.expression.replace('?', `$${params.length}`));
    }
    const filtered = conditions.length ? `SELECT * FROM (${sql}) f WHERE ${conditions.join(' AND ')}` : sql;
    return this.page(filtered, order, page, params);
  }
  users(page: Page) {
    return this.filtered(userSql, '"createdAt" DESC, id DESC', page, `concat_ws(' ', id::text, "firstName", "lastName")`, { expression: '? = ANY(roles)', value: page.role });
  }
  bookings(page: Page) {
    return this.filtered(bookingSql, '"confirmedAt" DESC, "requestId" DESC, "workerId" DESC', page, `concat_ws(' ', "requestId"::text, "workerId"::text, "farmerId"::text, title)`, { expression: 'status = ?', value: page.status });
  }
  support(page: Page) {
    return this.filtered(supportSql, '"createdAt" DESC, id DESC', page, `concat_ws(' ', id::text, "requesterId"::text, subject)`, { expression: 'status = ?', value: page.status });
  }
  reports(page: Page) {
    return this.filtered(reportSql, '"createdAt" DESC, id DESC', page, `concat_ws(' ', id::text, "reporterId"::text, "reportedUserId"::text, reason)`, { expression: 'action = ?', value: page.action });
  }

  async user(id: string) {
    const rows = await this.db.query(`${userSql} WHERE u.id = $1`, [id]);
    if (!rows.length) throw new NotFoundException('User not found.');
    return rows[0];
  }
  async booking(requestId: string, workerId: string) {
    const rows = await this.db.query(`${bookingSql} WHERE b."requestId" = $1 AND b."workerId" = $2`, [requestId, workerId]);
    if (!rows.length) throw new NotFoundException('Booking not found.');
    return rows[0];
  }

  private async snapshot(days: number) {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days + 1));
    const [counts] = await this.db.query(`SELECT
      (SELECT count(*) FROM users) AS users,
      (SELECT count(*) FROM bookings) AS bookings,
      (SELECT count(*) FROM support_tickets WHERE status = 'open') AS "openTickets",
      (SELECT count(*) FROM support_reports r LEFT JOIN admin_report_reviews v ON v."reportId" = r.id
        WHERE coalesce(v.status, 'pending') IN ('pending', 'reviewing')) AS reports,
      (SELECT count(*) FROM users WHERE 'farmer' = ANY(roles)) AS farmers,
      (SELECT count(*) FROM users WHERE 'labour' = ANY(roles)) AS workers,
      (SELECT count(*) FROM users WHERE "tractorServiceMode" IS NOT NULL) AS drivers,
      (SELECT count(*) FROM support_tickets WHERE status IN ('open','in_progress')) AS "supportQueue"`);
    const [registrations, bookings] = await Promise.all([
      this.db.query(`SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date, count(*) AS total,
        count(*) FILTER (WHERE 'farmer' = ANY(roles)) AS farmer, count(*) FILTER (WHERE 'labour' = ANY(roles)) AS labour
        FROM users WHERE "createdAt" >= $1 AND "createdAt" <= $2 GROUP BY 1`, [start, now]),
      this.db.query(`SELECT to_char("confirmedAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date, count(*) AS count
        FROM bookings WHERE "confirmedAt" >= $1 AND "confirmedAt" <= $2 GROUP BY 1`, [start, now]),
    ]);
    const regMap = new Map<string, { total: string; farmer: string; labour: string }>(registrations.map((r: any) => [r.date, r]));
    const bookingMap = new Map<string, string>(bookings.map((r: any) => [r.date, r.count]));
    const series = Array.from({ length: days }, (_, i) => {
      const date = new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10);
      const r = regMap.get(date);
      return { date, bookings: number(bookingMap.get(date)), registrations: {
        total: number(r?.total), farmer: number(r?.farmer), labour: number(r?.labour),
      } };
    });
    const totals: Counts = { users: number(counts.users), bookings: number(counts.bookings), openTickets: number(counts.openTickets),
      reports: number(counts.reports) };
    return { totals, series, farmers: number(counts.farmers), workers: number(counts.workers), drivers: number(counts.drivers), supportQueue: number(counts.supportQueue) };
  }

  async metrics(days: number) {
    const { totals, series } = await this.snapshot(days);
    return { totals, series };
  }
  async overview(days: number) {
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - days + 1));
    const [snapshot, rows] = await Promise.all([
      this.snapshot(days),
      this.db.query(`SELECT b.status, r."serviceType", count(*) AS total
        FROM bookings b JOIN labour_requests r ON r.id = b."requestId"
        WHERE b."confirmedAt" >= $1 AND b."confirmedAt" <= $2
        GROUP BY b.status, r."serviceType"`, [start, now]),
    ]);
    const { totals, series, farmers, workers, drivers, supportQueue } = snapshot;
    const byStatus: Record<string, number> = {};
    const byService: Record<string, number> = {};
    for (const row of rows) {
      byStatus[row.status] = (byStatus[row.status] ?? 0) + number(row.total);
      byService[row.serviceType] = (byService[row.serviceType] ?? 0) + number(row.total);
    }
    return { metrics: { farmers, workers, drivers, bookings: totals.bookings },
      series: series.map(s => ({ date: s.date, registrations: s.registrations.total, bookings: s.bookings })),
      breakdown: { byStatus, byService },
      queues: { support: supportQueue, reports: totals.reports } };
  }
}
