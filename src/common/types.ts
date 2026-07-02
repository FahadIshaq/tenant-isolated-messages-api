export interface AuthenticatedPrincipal {
  apiKeyId: string;
  tenantId: string;
  tenantName: string;
  label: string;
}

export interface MessageRecord {
  id: string;
  body: string;
  createdAt: Date;
}

export interface PaginatedMessages {
  threadId: string;
  messages: MessageRecord[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface MessageCursor {
  createdAt: string;
  id: string;
  /** Cursors are bound to the thread they were issued for. */
  threadId: string;
}
