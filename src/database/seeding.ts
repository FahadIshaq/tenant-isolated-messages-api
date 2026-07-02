import { createHash } from 'crypto';
import { Pool } from 'pg';

export interface SeedTenant {
  name: string;
  label: string;
  threadTitle: string;
  messages: string[];
  deterministicPrefix: string;
  deterministicSecret: string;
}

export interface SeedResult {
  tenant: string;
  label: string;
  threadId: string;
}

export const SEED_TENANTS: SeedTenant[] = [
  {
    name: 'Acme Corp',
    label: 'acme-admin',
    threadTitle: 'Acme onboarding',
    messages: [
      'Welcome to Acme Corp workspace.',
      'Your tenant data stays isolated here.',
      'This is the newest message in the Acme thread.',
    ],
    deterministicPrefix: 'tmk_acme0000',
    deterministicSecret: 'acme_demo_secret_key_do_not_use_in_prod',
  },
  {
    name: 'Globex Industries',
    label: 'globex-admin',
    threadTitle: 'Globex support',
    messages: [
      'Welcome to Globex Industries workspace.',
      'Only Globex users can read this thread.',
      'Latest Globex update at the bottom.',
    ],
    deterministicPrefix: 'tmk_glob0000',
    deterministicSecret: 'globex_demo_secret_key_do_not_use_in_prod',
  },
];

function hashApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey).digest('hex');
}

export function buildSeedApiKey(tenant: SeedTenant): string {
  return `${tenant.deterministicPrefix}_${tenant.deterministicSecret}`;
}

/** Idempotent: safe to run on every startup; never duplicates tenants, keys, threads, or messages. */
export async function seedDatabase(pool: Pool): Promise<SeedResult[]> {
  const results: SeedResult[] = [];

  for (const tenant of SEED_TENANTS) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const tenantResult = await client.query<{ id: string }>(
        `INSERT INTO tenants (name) VALUES ($1)
         ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [tenant.name],
      );
      const tenantId = tenantResult.rows[0].id;

      const rawKey = buildSeedApiKey(tenant);
      await client.query(
        `INSERT INTO api_keys (tenant_id, key_prefix, key_hash, label)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (key_prefix) DO UPDATE
           SET key_hash = EXCLUDED.key_hash,
               label = EXCLUDED.label,
               revoked_at = NULL`,
        [tenantId, tenant.deterministicPrefix, hashApiKey(rawKey), tenant.label],
      );

      const threadResult = await client.query<{ id: string }>(
        `INSERT INTO threads (tenant_id, title)
         SELECT $1, $2
         WHERE NOT EXISTS (
           SELECT 1 FROM threads WHERE tenant_id = $1 AND title = $2
         )
         RETURNING id`,
        [tenantId, tenant.threadTitle],
      );

      let threadId = threadResult.rows[0]?.id;
      if (!threadId) {
        const existingThread = await client.query<{ id: string }>(
          'SELECT id FROM threads WHERE tenant_id = $1 AND title = $2',
          [tenantId, tenant.threadTitle],
        );
        threadId = existingThread.rows[0]?.id;
      }

      if (!threadId) {
        throw new Error(`Failed to resolve thread id for ${tenant.name}`);
      }

      const existingMessages = await client.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM messages WHERE thread_id = $1',
        [threadId],
      );

      if (Number(existingMessages.rows[0]?.count ?? 0) === 0) {
        for (let i = 0; i < tenant.messages.length; i++) {
          await client.query(
            `INSERT INTO messages (tenant_id, thread_id, body, created_at)
             VALUES ($1, $2, $3, NOW() - ($4 || ' seconds')::interval)`,
            [
              tenantId,
              threadId,
              tenant.messages[i],
              String((tenant.messages.length - i) * 60),
            ],
          );
        }
      }

      await client.query('COMMIT');
      results.push({ tenant: tenant.name, label: tenant.label, threadId });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return results;
}
