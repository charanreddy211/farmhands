import { CallHandler, ExecutionContext, HttpException, HttpStatus, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { RateLimitService } from './rate-limit.service';

type RateLimitedRequest = Request & { user?: { id?: string } };

function numberEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

@Injectable()
export class RateLimitInterceptor implements NestInterceptor {
  constructor(private readonly rateLimits: RateLimitService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<RateLimitedRequest>();
    const response = context.switchToHttp().getResponse<Response>();
    const path = request.path || request.url.split('?')[0];
    if (!path.startsWith('/api/')) return next.handle();

    const rules = this.rulesFor(request.method.toUpperCase(), path, request);
    const identity = request.user?.id ? `user:${request.user.id}` : `ip:${request.ip || 'unknown'}`;
    const results = rules.map((rule) => this.rateLimits.consume(`${rule.name}:${identity}`, rule.limit, rule.windowSeconds));
    const result = results.reduce((current, next) => next.remaining < current.remaining ? next : current);
    response.setHeader('X-RateLimit-Limit', String(result.limit));
    response.setHeader('X-RateLimit-Remaining', String(result.remaining));
    response.setHeader('X-RateLimit-Reset', String(result.resetAt));
    if (results.some((item) => !item.allowed)) {
      const resetAt = Math.max(...results.map((item) => item.resetAt));
      response.setHeader('Retry-After', String(Math.max(1, resetAt - Math.floor(Date.now() / 1000))));
      throw new HttpException('Too many requests. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }
    return next.handle();
  }

  private rulesFor(method: string, path: string, request: RateLimitedRequest): { name: string; limit: number; windowSeconds: number }[] {
    const authWindow = numberEnv('AUTH_RATE_LIMIT_WINDOW_SECONDS', 900);
    if (path === '/api/auth/request-otp') {
      const phone = typeof request.body?.phone === 'string' ? request.body.phone.trim() : '';
      const phoneKey = phone
        ? createHash('sha256').update(phone).digest('hex').slice(0, 24)
        : 'missing-phone';
      return [
        { name: 'auth-request-otp-ip', limit: numberEnv('AUTH_IP_RATE_LIMIT', 20), windowSeconds: authWindow },
        { name: `auth-request-otp-phone:${phoneKey}`, limit: numberEnv('AUTH_REQUEST_OTP_LIMIT', 5), windowSeconds: authWindow },
      ];
    }
    if (path === '/api/auth/verify-otp') {
      return [{ name: 'auth-verify-otp', limit: numberEnv('AUTH_VERIFY_OTP_LIMIT', 10), windowSeconds: authWindow }];
    }
    if (path === '/api/requests/image' || path.endsWith('/profile-image')) {
      return [{ name: 'media-upload', limit: numberEnv('MEDIA_UPLOAD_RATE_LIMIT', 10), windowSeconds: numberEnv('MEDIA_UPLOAD_WINDOW_SECONDS', 3600) }];
    }
    if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
      return [{ name: 'api-mutation', limit: numberEnv('API_MUTATION_RATE_LIMIT_PER_MINUTE', 120), windowSeconds: 60 }];
    }
    return [{ name: 'api-read', limit: numberEnv('API_RATE_LIMIT_PER_MINUTE', 300), windowSeconds: 60 }];
  }
}
