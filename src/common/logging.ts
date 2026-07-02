import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Request, Response, NextFunction } from 'express';
import { emitJsonLog } from './json-logger';

export interface RequestContext {
  requestId: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    requestContext?: RequestContext;
  }
}

// Bounded charset/length so a hostile X-Request-Id cannot bloat or pollute log lines.
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

@Injectable()
export class RequestContextMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    const incoming = req.header('x-request-id')?.trim();
    req.requestContext = {
      requestId:
        incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID(),
    };
    next();
  }
}

export interface StructuredLogPayload {
  level: 'info' | 'warn' | 'error';
  event: string;
  requestId: string;
  tenantId?: string;
  tenantName?: string;
  outcome: string;
  httpStatus: number;
  threadId?: string;
  reason?: string;
  stack?: string;
}

@Injectable()
export class StructuredLogger {
  logFailure(payload: StructuredLogPayload): void {
    emitJsonLog({ ...payload });
  }

  logSuccess(payload: Omit<StructuredLogPayload, 'level'>): void {
    emitJsonLog({ level: 'info', ...payload });
  }
}
