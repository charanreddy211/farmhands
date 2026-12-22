import { CallHandler, ExecutionContext, HttpException, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { MetricsService } from './metrics.service';

type ObservedRequest = Request & { requestId?: string; user?: { id?: string } };

function requestIdFromHeader(value: string | string[] | undefined): string | null {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!candidate) return null;
  const trimmed = candidate.trim();
  return /^[a-zA-Z0-9._:-]{8,100}$/.test(trimmed) ? trimmed : null;
}

@Injectable()
export class RequestObservabilityInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<ObservedRequest>();
    const response = http.getResponse<Response>();
    const requestId = requestIdFromHeader(request.headers['x-request-id']) ?? randomUUID();
    const startedAt = Date.now();

    request.requestId = requestId;
    response.setHeader('X-Request-ID', requestId);

    const writeLog = (statusCode: number, error?: unknown) => {
      const entry = {
        requestId,
        method: request.method,
        // Never put query parameters into logs. Search and reverse-geocode
        // requests can contain exact coordinates and user identifiers.
        path: request.path || request.url.split('?')[0],
        statusCode,
        durationMs: Date.now() - startedAt,
        userId: request.user?.id ?? null,
        ...(error ? { error: error instanceof Error ? error.message : String(error) } : {}),
      };
      this.metrics.record(statusCode, entry.durationMs);
      response.setHeader('X-Response-Time-Ms', String(entry.durationMs));
      const serialized = JSON.stringify(entry);
      if (statusCode >= 500) this.logger.error(serialized);
      else this.logger.log(serialized);
    };

    return next.handle().pipe(
      tap(() => writeLog(response.statusCode)),
      catchError((error: unknown) => {
        const statusCode = error instanceof HttpException
          ? error.getStatus()
          : response.statusCode >= 400 ? response.statusCode : 500;
        writeLog(statusCode, error);
        return throwError(() => error);
      }),
    );
  }
}
