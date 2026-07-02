import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, timingSafeEqual } from 'crypto';
import { Request } from 'express';
import { DatabaseService } from '../database/database.service';
import { AuthenticatedPrincipal } from '../common/types';

declare module 'express-serve-static-core' {
  interface Request {
    principal?: AuthenticatedPrincipal;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (!header) {
    return null;
  }

  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return null;
  }

  return token.trim();
}

function hashApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey).digest('hex');
}

function extractKeyPrefix(rawKey: string): string | null {
  const parts = rawKey.split('_');
  if (parts.length < 3 || parts[0] !== 'tmk') {
    return null;
  }
  return `${parts[0]}_${parts[1]}`;
}

@Injectable()
export class ApiKeyAuthGuard implements CanActivate {
  constructor(private readonly database: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request>();
    const token = extractBearerToken(req);

    if (!token) {
      throw new UnauthorizedException('Missing or invalid Authorization header');
    }

    const prefix = extractKeyPrefix(token);
    if (!prefix) {
      throw new UnauthorizedException('Invalid API key format');
    }

    const record = await this.database.findApiKeyByPrefix(prefix);
    if (!record) {
      throw new UnauthorizedException('Invalid or revoked API key');
    }

    // Constant-time comparison of the SHA-256 digests; both are 32 bytes.
    const candidate = Buffer.from(hashApiKey(token), 'hex');
    const stored = Buffer.from(record.keyHash, 'hex');
    if (
      candidate.length !== stored.length ||
      !timingSafeEqual(candidate, stored)
    ) {
      throw new UnauthorizedException('Invalid or revoked API key');
    }

    req.principal = record.principal;
    return true;
  }
}
