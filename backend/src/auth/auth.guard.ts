import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Request } from 'express';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity';
import { IS_PUBLIC_KEY } from './public.decorator';
import { readSessionToken } from './auth-token';

export type AuthenticatedRequest = Request & { user: { id: string } };

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const token = authorization?.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length).trim()
      : '';
    const claims = token ? readSessionToken(token) : null;
    if (!claims) throw new UnauthorizedException('Sign in to continue.');

    const user = await this.users.findOne({ where: { id: claims.userId } });
    if (!user) throw new UnauthorizedException('Your session has expired. Sign in again.');
    if (claims.sessionVersion !== user.sessionVersion) {
      throw new UnauthorizedException('Your session has been signed out. Sign in again.');
    }
    request.user = { id: user.id };
    return true;
  }
}
