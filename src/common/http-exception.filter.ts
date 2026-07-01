import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ExceptionFilter,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { StructuredLogger } from './logging';

@Catch(UnauthorizedException)
export class UnauthorizedLoggingFilter implements ExceptionFilter {
  constructor(private readonly structuredLogger: StructuredLogger) {}

  catch(exception: UnauthorizedException, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const status = exception.getStatus();
    const requestId = req.requestContext?.requestId ?? 'unknown';

    this.structuredLogger.logFailure({
      level: 'warn',
      event: 'authentication_failed',
      requestId,
      outcome: 'unauthenticated',
      httpStatus: status,
      reason: exception.message,
    });

    res.status(status).json({
      statusCode: status,
      message: exception.message,
      error: 'Unauthorized',
      requestId,
    });
  }
}

@Catch(NotFoundException, BadRequestException)
export class HttpExceptionLoggingFilter implements ExceptionFilter {
  constructor(private readonly structuredLogger: StructuredLogger) {}

  catch(
    exception: NotFoundException | BadRequestException,
    host: ArgumentsHost,
  ): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const status = exception.getStatus();
    const requestId = req.requestContext?.requestId ?? 'unknown';
    const principal = req.principal;
    const threadId =
      typeof req.params?.threadId === 'string' ? req.params.threadId : undefined;

    const outcome =
      status === 404
        ? 'thread_not_found'
        : status === 400
          ? 'bad_request'
          : 'request_failed';

    this.structuredLogger.logFailure({
      level: 'warn',
      event: 'fetch_thread_messages_failed',
      requestId,
      tenantId: principal?.tenantId,
      tenantName: principal?.tenantName,
      outcome,
      httpStatus: status,
      threadId,
      reason: exception.message,
    });

    res.status(status).json({
      statusCode: status,
      message: exception.message,
      error: exception.name,
      requestId,
    });
  }
}
