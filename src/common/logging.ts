import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Request, Response, NextFunction } from 'express';

export interface RequestContext {
  requestId: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    requestContext?: RequestContext;
  }
}

@Injectable()
export class RequestContextMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    const incoming = req.header('x-request-id');
    req.requestContext = {
      requestId: incoming && incoming.trim().length > 0 ? incoming.trim() : randomUUID(),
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
}

@Injectable()
export class StructuredLogger {
  private readonly logger = new Logger('Http');

  logFailure(payload: StructuredLogPayload): void {
    this.logger.warn(JSON.stringify(payload));
  }

  logSuccess(payload: Omit<StructuredLogPayload, 'level'>): void {
    this.logger.log(
      JSON.stringify({
        level: 'info',
        ...payload,
      }),
    );
  }
}
