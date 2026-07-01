import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';
import { AuthenticatedPrincipal, MessageCursor, MessageRecord } from '../common/types';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly pool: Pool;

  constructor() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is required');
    }
    this.pool = new Pool({ connectionString });
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async findPrincipalByApiKey(
    keyPrefix: string,
    keyHash: string,
  ): Promise<AuthenticatedPrincipal | null> {
    const result = await this.pool.query<{
      api_key_id: string;
      tenant_id: string;
      tenant_name: string;
      label: string;
    }>(
      `
      SELECT
        ak.id AS api_key_id,
        t.id AS tenant_id,
        t.name AS tenant_name,
        ak.label
      FROM api_keys ak
      INNER JOIN tenants t ON t.id = ak.tenant_id
      WHERE ak.key_prefix = $1
        AND ak.key_hash = $2
        AND ak.revoked_at IS NULL
      LIMIT 1
      `,
      [keyPrefix, keyHash],
    );

    const row = result.rows[0];
    if (!row) {
      return null;
    }

    return {
      apiKeyId: row.api_key_id,
      tenantId: row.tenant_id,
      tenantName: row.tenant_name,
      label: row.label,
    };
  }

  async threadExistsForTenant(
    threadId: string,
    tenantId: string,
  ): Promise<boolean> {
    const result = await this.pool.query<{ exists: boolean }>(
      `
      SELECT EXISTS (
        SELECT 1
        FROM threads
        WHERE id = $1
          AND tenant_id = $2
      ) AS exists
      `,
      [threadId, tenantId],
    );

    return Boolean(result.rows[0]?.exists);
  }

  async fetchMessagesForThread(params: {
    threadId: string;
    tenantId: string;
    limit: number;
    cursor: MessageCursor | null;
  }): Promise<{ messages: MessageRecord[]; hasMore: boolean }> {
    const { threadId, tenantId, limit, cursor } = params;

    const values: Array<string | number | Date> = [threadId, tenantId, limit + 1];
    let cursorClause = '';

    if (cursor) {
      values.push(cursor.createdAt, cursor.id);
      cursorClause = `
        AND (m.created_at, m.id) < ($4::timestamptz, $5::uuid)
      `;
    }

    const result = await this.pool.query<{
      id: string;
      body: string;
      created_at: Date;
    }>(
      `
      SELECT m.id, m.body, m.created_at
      FROM messages m
      INNER JOIN threads t
        ON t.id = m.thread_id
       AND t.tenant_id = m.tenant_id
      WHERE m.thread_id = $1
        AND m.tenant_id = $2
        ${cursorClause}
      ORDER BY m.created_at DESC, m.id DESC
      LIMIT $3
      `,
      values,
    );

    const hasMore = result.rows.length > limit;
    const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;

    const messages: MessageRecord[] = pageRows
      .map((row) => ({
        id: row.id,
        body: row.body,
        createdAt: row.created_at,
      }))
      .reverse();

    return { messages, hasMore };
  }
}
