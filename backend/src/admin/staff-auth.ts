import { Body, CanActivate, ConflictException, Controller, ExecutionContext, HttpCode, Injectable, Post, Get, Req, SetMetadata, UnauthorizedException, ForbiddenException, UseGuards, HttpException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, MoreThan, Repository } from 'typeorm';
import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import type { Request } from 'express';
import { Public } from '../auth/public.decorator';
import { Staff, StaffRole, STAFF_ROLES, StaffSession } from './staff.entity';
import { hashPassword, newStaffToken, tokenHash, verifyPassword } from './staff-security';
import { setupAccess, setupAvailable } from './staff-setup';

const SESSION_SECONDS = 28800;
export type StaffIdentity = { id: string; email: string; role: StaffRole };
export type StaffRequest = Request & { staff: StaffIdentity; staffTokenHash: string };
const identity = (s: Staff): StaffIdentity => ({ id: s.id, email: s.email, role: s.role });
const ROLES_KEY = 'admin:roles';
export const StaffAccess = (...roles: StaffRole[]) => SetMetadata(ROLES_KEY, roles);

class LoginDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MaxLength(128) password!: string;
}
class SetupDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(14) @MaxLength(128) password!: string;
  @IsOptional() @IsString() @MaxLength(512) setupKey?: string;
}

@Injectable()
export class StaffLoginLimit implements CanActivate {
  private readonly buckets = new Map<string, { count: number; until: number }>();
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const now = Date.now();
    for (const [key, bucket] of this.buckets) if (bucket.until <= now) this.buckets.delete(key);
    const key = req.ip || 'unknown';
    let bucket = this.buckets.get(key);
    if (!bucket) {
      if (this.buckets.size >= 10000) throw new HttpException('Too many login attempts.', 429);
      bucket = { count: 0, until: now + 15 * 60 * 1000 };
      this.buckets.set(key, bucket);
    }
    if (++bucket.count > 10) throw new HttpException('Too many login attempts.', 429);
    return true;
  }
}

@Injectable()
export class StaffGuard implements CanActivate {
  constructor(
    @InjectRepository(StaffSession) private readonly sessions: Repository<StaffSession>,
    @InjectRepository(Staff) private readonly staff: Repository<Staff>,
    private readonly reflector: Reflector,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<StaffRequest>();
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '');
    if (!match) throw new UnauthorizedException('Staff sign in required.');
    const digest = tokenHash(match[1]);
    const session = await this.sessions.findOne({ where: { tokenHash: digest, expiresAt: MoreThan(new Date()) } });
    const staff = session && await this.staff.findOne({ where: { id: session.staffId, enabled: true } });
    if (!staff || !STAFF_ROLES.includes(staff.role)) throw new UnauthorizedException('Staff session expired.');
    const roles = this.reflector.getAllAndOverride<StaffRole[]>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (roles && !roles.includes(staff.role)) throw new ForbiddenException('Staff role cannot access this resource.');
    req.staff = identity(staff);
    req.staffTokenHash = digest;
    return true;
  }
}

@Public()
@Controller(['admin/auth', 'admin'])
export class StaffAuthController {
  constructor(
    @InjectRepository(Staff) private readonly staff: Repository<Staff>,
    @InjectRepository(StaffSession) private readonly sessions: Repository<StaffSession>,
  ) {}

  @Get('setup-status')
  async setupStatus(@Req() req: Request) {
    const access = setupAvailable(req);
    if (!access.enabled) return { ...access, enabled: false };
    const count = await this.staff.count();
    return { ...access, enabled: count === 0 };
  }

  @Post('setup')
  @UseGuards(StaffLoginLimit)
  async setup(@Body() body: SetupDto, @Req() req: Request) {
    if (setupAccess(req, body.setupKey) === 'unavailable') throw new ForbiddenException('Admin setup is unavailable or the setup key is invalid.');
    const passwordHash = await hashPassword(body.password);
    await this.staff.manager.transaction(async manager => {
      // Serialize initial setup with other inserts, including the provisioning CLI.
      await manager.query('LOCK TABLE admin_staff IN EXCLUSIVE MODE');
      const repository = manager.getRepository(Staff);
      if (await repository.count()) throw new ConflictException('Admin setup has already been completed.');
      await repository.save({ email: body.email.trim().toLowerCase(), passwordHash, role: 'admin', enabled: true });
    });
    return { created: true };
  }

  @Post('login')
  @HttpCode(200)
  @UseGuards(StaffLoginLimit)
  async login(@Body() body: LoginDto, @Req() req: Request) {
    const email = body.email.trim().toLowerCase();
    const token = newStaffToken();
    const staff = await this.staff.manager.transaction(async manager => {
      const staff = await manager.getRepository(Staff).createQueryBuilder('s').addSelect('s.passwordHash')
        .where('s.email = :email', { email }).setLock('pessimistic_write').getOne();
      const valid = await verifyPassword(body.password, staff?.passwordHash ?? null);
      if (!valid || !staff?.enabled || !STAFF_ROLES.includes(staff.role)) throw new UnauthorizedException('Invalid staff credentials.');
      const sessions = manager.getRepository(StaffSession);
      await sessions.delete({ staffId: staff.id, expiresAt: LessThanOrEqual(new Date()) });
      await sessions.save({ tokenHash: tokenHash(token), staffId: staff.id, expiresAt: new Date(Date.now() + SESSION_SECONDS * 1000) });
      return identity(staff);
    });
    const result = { staff };
    // Both login paths share credentials; their response names follow the console contracts.
    return req.path.includes('/admin/auth/')
      ? { ...result, accessToken: token, expiresIn: SESSION_SECONDS }
      : { ...result, token };
  }

  @Get('me')
  @UseGuards(StaffGuard)
  me(@Req() req: StaffRequest): StaffIdentity { return req.staff; }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(StaffGuard)
  async logout(@Req() req: StaffRequest) {
    await this.sessions.delete({ tokenHash: req.staffTokenHash });
    return { loggedOut: true };
  }
}
