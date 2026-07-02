import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import {
  AuthenticatedPrincipal,
  MessageCursor,
  PaginatedMessages,
} from '../common/types';

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const POSITIVE_INTEGER = /^\d+$/;

function encodeCursor(cursor: MessageCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

function decodeCursor(raw: string, threadId: string): MessageCursor {
  let parsed: MessageCursor;
  try {
    const decoded = Buffer.from(raw, 'base64url').toString('utf8');
    parsed = JSON.parse(decoded) as MessageCursor;

    if (
      typeof parsed.createdAt !== 'string' ||
      typeof parsed.id !== 'string' ||
      typeof parsed.threadId !== 'string' ||
      Number.isNaN(Date.parse(parsed.createdAt))
    ) {
      throw new Error('Invalid cursor shape');
    }
  } catch {
    throw new BadRequestException('Invalid cursor');
  }

  // A cursor issued for one thread must not paginate another.
  if (parsed.threadId !== threadId) {
    throw new BadRequestException('Cursor does not belong to this thread');
  }

  return parsed;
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
    const cursor = cursorRaw ? decodeCursor(cursorRaw, threadId) : null;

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
        threadId,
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

    if (!POSITIVE_INTEGER.test(limitRaw)) {
      throw new BadRequestException('limit must be a positive integer');
    }

    const parsed = Number(limitRaw);
    if (parsed < 1 || parsed > MAX_LIMIT) {
      throw new BadRequestException(
        `limit must be between 1 and ${MAX_LIMIT}`,
      );
    }

    return parsed;
  }
}

export { encodeCursor, decodeCursor };
