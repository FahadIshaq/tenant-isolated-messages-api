import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import {
  AuthenticatedPrincipal,
  MessageCursor,
  PaginatedMessages,
} from '../common/types';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function encodeCursor(cursor: MessageCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): MessageCursor {
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    const parsed = JSON.parse(decoded) as MessageCursor;

    if (
      typeof parsed.createdAt !== 'string' ||
      typeof parsed.id !== 'string' ||
      Number.isNaN(Date.parse(parsed.createdAt))
    ) {
      throw new Error('Invalid cursor shape');
    }

    return parsed;
  } catch {
    throw new BadRequestException('Invalid cursor');
  }
}

@Injectable()
export class MessagesService {
  constructor(private readonly database: DatabaseService) {}

  async getThreadMessages(params: {
    threadId: string;
    principal: AuthenticatedPrincipal;
    cursorRaw?: string;
    limitRaw?: string;
  }): Promise<PaginatedMessages> {
    const { threadId, principal, cursorRaw, limitRaw } = params;
    const limit = this.parseLimit(limitRaw);
    const cursor = cursorRaw ? decodeCursor(cursorRaw) : null;

    const threadExists = await this.database.threadExistsForTenant(
      threadId,
      principal.tenantId,
    );

    if (!threadExists) {
      throw new NotFoundException('Thread not found');
    }

    const { messages, hasMore } = await this.database.fetchMessagesForThread({
      threadId,
      tenantId: principal.tenantId,
      limit,
      cursor,
    });

    let nextCursor: string | null = null;
    if (hasMore && messages.length > 0) {
      const oldestInPage = messages[0];
      nextCursor = encodeCursor({
        createdAt: oldestInPage.createdAt.toISOString(),
        id: oldestInPage.id,
      });
    }

    return {
      threadId,
      messages,
      nextCursor,
      hasMore,
    };
  }

  private parseLimit(limitRaw?: string): number {
    if (!limitRaw) {
      return DEFAULT_LIMIT;
    }

    const parsed = Number.parseInt(limitRaw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      throw new BadRequestException('limit must be a positive integer');
    }

    return Math.min(parsed, MAX_LIMIT);
  }
}

export { encodeCursor, decodeCursor };
