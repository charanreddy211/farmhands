import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { StaffRequest } from '../admin/staff-auth';
import { STAFF_ROLES, StaffRole } from '../admin/staff.entity';
import { hashPassword } from '../admin/staff-security';
import { RecordItem, ReviewStatus, TicketStatus } from './admin-operations.types';

type Page = { limit?: number; offset?: number; q?: string; status?: string };
type Row = Omit<RecordItem, 'date'> & { date: Date | string };

// Only operational metadata is exposed; push bodies, credentials and report text are excluded.
const notificationRows = `SELECT id, left(coalesce(payload->'data'->>'type', 'notification'), 120) AS name,
  'Delivery attempts: ' || "attemptCount"::text AS detail, 'notification' AS category,
  status, "createdAt" AS date FROM notification_outbox`;
const staffRows = `SELECT id, email AS name, 'Staff account' AS detail, role AS category,
  CASE WHEN enabled THEN 'enabled' ELSE 'disabled' END AS status, "createdAt" AS date FROM admin_staff`;
const auditRows = `SELECT id, "actorEmail" AS name,
  concat("targetId"::text, ': ', "previousStatus", ' → ', "newStatus", ' · ', reason) AS detail, "targetType" AS category,
  "newStatus" AS status, "createdAt" AS date FROM admin_operation_audit`;
const ticketRows = `SELECT id, subject AS name, 'Requester ' || "requesterId"::text AS detail,
  'support' AS category, status, "createdAt" AS date FROM support_tickets`;
const reportRows = `SELECT r.id, r.reason AS name, 'Report ' || r.id::text AS detail,
  r.action AS category, coalesce(v.status, 'pending') AS status, r."createdAt" AS date
  FROM support_reports r LEFT JOIN admin_report_reviews v ON v."reportId" = r.id`;

const normalize = (row: Row): RecordItem => ({
  id: row.id, name: row.name, detail: row.detail, category: row.category,
  status: row.status, date: new Date(row.date).toISOString(),
});

@Injectable()
export class AdminOperationsService {
  constructor(private readonly db: DataSource) {}

  private async page(sql: string, page: Page, statuses?: readonly string[]) {
    if (page.status && (!statuses || !statuses.includes(page.status))) {
      throw new BadRequestException('Invalid status filter.');
    }
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (page.q?.trim()) {
      params.push(page.q.trim());
      conditions.push(`strpos(lower(concat_ws(' ', id::text, name, detail, category, status)), lower($${params.length}::text)) > 0`);
    }
    if (page.status) {
      params.push(page.status);
      conditions.push(`status = $${params.length}`);
    }
    const source = `FROM (${sql}) records${conditions.length ? ` WHERE ${conditions.join(' AND ')}` : ''}`;
    const [counts, rows] = await Promise.all([
      this.db.query(`SELECT count(*) AS total ${source}`, params),
      this.db.query(`SELECT * ${source} ORDER BY date DESC, id DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, page.limit ?? 25, page.offset ?? 0]),
    ]);
    return { items: (rows as Row[]).map(normalize), total: Number(counts[0].total) };
  }

  notifications(page: Page) { return this.page(notificationRows, page, ['pending', 'processing', 'sent', 'failed']); }
  staff(page: Page) { return this.page(staffRows, page, ['enabled', 'disabled']); }
  audit(page: Page) { return this.page(auditRows, page); }

  // Recheck and lock the staff session during writes so revocation cannot race the mutation.
  private async authorize(manager: EntityManager, req: StaffRequest) {
    const rows = await manager.query(`SELECT s.id, s.email, s.role, s.enabled FROM admin_staff s
      JOIN admin_sessions t ON t."staffId" = s.id
      WHERE s.id = $1 AND t."tokenHash" = $2 AND t."expiresAt" > now()
      FOR SHARE OF s, t`, [req.staff.id, req.staffTokenHash]);
    const staff = rows[0];
    if (!staff?.enabled) throw new UnauthorizedException('Staff session expired.');
    if (!['admin', 'support'].includes(staff.role)) throw new ForbiddenException('Staff role cannot access this resource.');
    return staff as { id: string; email: string; role: string };
  }

  private reason(value: string) {
    const reason = value.trim();
    if (!reason || reason.length > 500) throw new BadRequestException('A reason of 1 to 500 characters is required.');
    return reason;
  }

  private async auditWrite(manager: EntityManager, staff: { id: string; email: string; role: string },
    targetType: string, id: string, previous: string, next: string, reason: string) {
    await manager.query(`INSERT INTO admin_operation_audit
      ("actorId", "actorEmail", "actorRole", "targetType", "targetId", "previousStatus", "newStatus", reason)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [staff.id, staff.email, staff.role, targetType, id, previous, next, reason]);
  }

  async createStaff(input: { email: string; password: string; role: StaffRole }, req: StaffRequest) {
    if (!['admin', 'support', 'analyst'].includes(input.role)) throw new BadRequestException('Invalid staff role.');
    const email = input.email.trim().toLowerCase();
    return this.db.transaction(async manager => {
      const actor = await this.authorize(manager, req);
      if (actor.role !== 'admin') throw new ForbiddenException('Administrator access required.');
      const passwordHash = await hashPassword(input.password);
      const rows = await manager.query(`INSERT INTO admin_staff (email, "passwordHash", role, enabled)
        VALUES ($1,$2,$3,true) ON CONFLICT (email) DO NOTHING RETURNING id, email, role`, [email, passwordHash, input.role]);
      if (!rows.length) throw new ConflictException('A staff account with this email already exists.');
      await this.auditWrite(manager, actor, 'staff', rows[0].id, 'none', input.role + ':enabled', 'Staff account created');
      return { id: rows[0].id, name: rows[0].email, detail: 'Staff account', category: rows[0].role, status: 'enabled', date: new Date().toISOString() };
    });
  }

  async updateStaff(id: string, input: { role?: StaffRole; enabled?: boolean; reason: string }, req: StaffRequest) {
    const reason = this.reason(input.reason);
    if (input.role === undefined && input.enabled === undefined) throw new BadRequestException('Choose a staff change.');
    if (input.role !== undefined && !STAFF_ROLES.includes(input.role)) throw new BadRequestException('Invalid staff role.');
    return this.db.transaction(async manager => {
      // Serialize staff changes and preserve at least one enabled administrator.
      const accounts = await manager.query('SELECT id, email, role, enabled FROM admin_staff ORDER BY id FOR UPDATE');
      const actor = await this.authorize(manager, req);
      if (actor.role !== 'admin') throw new ForbiddenException('Administrator access required.');
      if (actor.id === id) throw new BadRequestException('You cannot change your own staff access.');
      const target = accounts.find((account: { id: string }) => account.id === id);
      if (!target) throw new NotFoundException('Staff account not found.');
      const role = input.role ?? target.role;
      const enabled = input.enabled ?? target.enabled;
      if (role === target.role && enabled === target.enabled) throw new ConflictException('Staff access is unchanged.');
      if (target.role === 'admin' && target.enabled && (role !== 'admin' || !enabled) &&
        !accounts.some((account: { id: string; role: string; enabled: boolean }) => account.id !== id && account.role === 'admin' && account.enabled)) {
        throw new ConflictException('At least one enabled administrator is required.');
      }
      await manager.query('UPDATE admin_staff SET role = $2, enabled = $3 WHERE id = $1', [id, role, enabled]);
      await manager.query('DELETE FROM admin_sessions WHERE "staffId" = $1', [id]);
      const state = (r: string, active: boolean) => r + ':' + (active ? 'enabled' : 'disabled');
      await this.auditWrite(manager, actor, 'staff', id, state(target.role, target.enabled), state(role, enabled), reason);
      return { id, name: target.email, detail: 'Staff account', category: role, status: enabled ? 'enabled' : 'disabled', date: new Date().toISOString() };
    });
  }

  async updateSupport(id: string, status: TicketStatus, reasonInput: string, req: StaffRequest) {
    const reason = this.reason(reasonInput);
    return this.db.transaction(async manager => {
      const staff = await this.authorize(manager, req);
      const rows = await manager.query('SELECT status FROM support_tickets WHERE id = $1 FOR UPDATE', [id]);
      if (!rows.length) throw new NotFoundException('Support ticket not found.');
      const previous = rows[0].status as TicketStatus;
      const allowed: Record<TicketStatus, readonly TicketStatus[]> = {
        open: ['in_progress', 'resolved'], in_progress: ['resolved'], resolved: [],
      };
      if (!allowed[previous]?.includes(status)) throw new ConflictException('Invalid support status transition.');
      await manager.query('UPDATE support_tickets SET status = $2 WHERE id = $1', [id, status]);
      await this.auditWrite(manager, staff, 'support', id, previous, status, reason);
      const updated: Row[] = await manager.query(`SELECT * FROM (${ticketRows}) x WHERE id = $1`, [id]);
      return normalize(updated[0]);
    });
  }

  async updateReport(id: string, status: ReviewStatus, reasonInput: string, req: StaffRequest) {
    const reason = this.reason(reasonInput);
    return this.db.transaction(async manager => {
      const staff = await this.authorize(manager, req);
      // Lock the parent even when no review row exists yet.
      const reports = await manager.query('SELECT id FROM support_reports WHERE id = $1 FOR UPDATE', [id]);
      if (!reports.length) throw new NotFoundException('Report not found.');
      const reviews = await manager.query('SELECT status FROM admin_report_reviews WHERE "reportId" = $1', [id]);
      const previous = (reviews[0]?.status ?? 'pending') as ReviewStatus;
      const allowed: Record<ReviewStatus, readonly ReviewStatus[]> = {
        pending: ['reviewing', 'dismissed'], reviewing: ['resolved', 'dismissed'], resolved: [], dismissed: [],
      };
      if (!allowed[previous]?.includes(status)) throw new ConflictException('Invalid report status transition.');
      await manager.query(`INSERT INTO admin_report_reviews ("reportId", status, "reviewedBy", "updatedAt")
        VALUES ($1,$2,$3,now()) ON CONFLICT ("reportId") DO UPDATE
        SET status = EXCLUDED.status, "reviewedBy" = EXCLUDED."reviewedBy", "updatedAt" = EXCLUDED."updatedAt"`, [id, status, staff.id]);
      await this.auditWrite(manager, staff, 'report', id, previous, status, reason);
      const updated: Row[] = await manager.query(`SELECT * FROM (${reportRows}) x WHERE id = $1`, [id]);
      return normalize(updated[0]);
    });
  }
}
