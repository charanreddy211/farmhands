import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Request, Response } from 'express';

type ObservedRequest = Request & { requestId?: string };
type ExceptionResponse = { message?: string | string[]; error?: string; statusCode?: number };

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<ObservedRequest>();
    const status = exception instanceof HttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
    const raw = exception instanceof HttpException ? exception.getResponse() : null;
    const payload = typeof raw === 'object' && raw !== null ? raw as ExceptionResponse : null;
    const message = payload?.message
      ?? (typeof raw === 'string' ? raw : exception instanceof Error ? exception.message : 'Internal server error');

    response.status(status).json({
      statusCode: status,
      error: payload?.error ?? (status >= 500 ? 'Internal Server Error' : 'Request Error'),
      message,
      requestId: request.requestId ?? null,
      timestamp: new Date().toISOString(),
      path: request.originalUrl || request.url,
    });
  }
}
