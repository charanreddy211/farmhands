import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Request, Response } from 'express';

type ObservedRequest = Request & { requestId?: string };
type ExceptionResponse = { message?: string | string[]; error?: string; statusCode?: number };
type MulterLikeError = Error & { code?: string };

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<ObservedRequest>();
    const uploadError = exception as MulterLikeError;
    const uploadStatus = uploadError?.code === 'LIMIT_FILE_SIZE' || uploadError?.code === 'LIMIT_PART_COUNT'
      ? HttpStatus.PAYLOAD_TOO_LARGE
      : uploadError?.code?.startsWith('LIMIT_') ? HttpStatus.BAD_REQUEST : null;
    const status = uploadStatus ?? (exception instanceof HttpException
      ? exception.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR);
    const raw = exception instanceof HttpException ? exception.getResponse() : null;
    const payload = typeof raw === 'object' && raw !== null ? raw as ExceptionResponse : null;
    const message = uploadStatus
      ? (status === HttpStatus.PAYLOAD_TOO_LARGE ? 'Uploaded image is too large.' : 'Upload contains too many parts.')
      : status >= 500
      ? 'Internal server error.'
      : payload?.message
        ?? (typeof raw === 'string' ? raw : exception instanceof Error ? exception.message : 'Request failed.');

    response.status(status).json({
      statusCode: status,
      error: payload?.error ?? (status >= 500 ? 'Internal Server Error' : 'Request Error'),
      message,
      requestId: request.requestId ?? null,
      timestamp: new Date().toISOString(),
      // Error responses should not echo query parameters such as coordinates.
      path: request.path || request.url.split('?')[0],
    });
  }
}
