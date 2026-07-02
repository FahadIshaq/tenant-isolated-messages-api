import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { StructuredLogger } from './logging';

function outcomeForStatus(status: number, threadId?: string): string {
  switch (status) {
    case 401:
      return 'unauthenticated';
    case 404:
      // 404s outside the messages route (no :threadId param) are unknown paths.
      return threadId ? 'thread_not_found' : 'route_not_found';
    case 400:
      return 'bad_request';
    default:
      return status >= 500 ? 'internal_error' : 'request_failed';
  }
}

/**
 * Catch-all filter: every failed request — including unexpected 500s such as
 * a lost database connection — emits one structured JSON log line with
 * requestId, tenant, outcome, and httpStatus.
 */
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(private readonly structuredLogger: StructuredLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    const isHttpException = exception instanceof HttpException;
    const status = isHttpException ? exception.getStatus() : 500;
    const requestId = req.requestContext?.requestId ?? 'unknown';
    const principal = req.principal;
    const threadId =
      typeof req.params?.threadId === 'string' ? req.params.threadId : undefined;

    this.structuredLogger.logFailure({
      level: status >= 500 ? 'error' : 'warn',
      event: 'http_request_failed',
      requestId,
      tenantId: principal?.tenantId,
      tenantName: principal?.tenantName,
      outcome: outcomeForStatus(status, threadId),
      httpStatus: status,
      threadId,
      reason: isHttpException ? exception.message : String(exception),
      ...(status >= 500 && exception instanceof Error
        ? { stack: exception.stack }
        : {}),
    });

    res.status(status).json({
      statusCode: status,
      // Internal error details are logged, never sent to clients.
      message:
        isHttpException && status < 500 ? exception.message : 'Internal server error',
      error: isHttpException ? exception.name : 'InternalServerError',
      requestId,
    });
  }
}
