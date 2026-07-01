import { createHash } from 'crypto';
import { Pool } from 'pg';

interface SeedTenant {
  name: string;
  label: string;
  threadTitle: string;
  messages: string[];
  deterministicPrefix: string;
  deterministicSecret: string;
}

const TENANTS: SeedTenant[] = [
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

function buildApiKey(prefix: string, secret: string): string {
  return `${prefix}_${secret}`;
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const issuedKeys: Array<{
    tenant: string;
    label: string;
    apiKey: string;
    threadId: string;
  }> = [];

  try {
    for (const tenant of TENANTS) {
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

        const rawKey = buildApiKey(
          tenant.deterministicPrefix,
          tenant.deterministicSecret,
        );
        const keyHash = hashApiKey(rawKey);

        await client.query(
          `INSERT INTO api_keys (tenant_id, key_prefix, key_hash, label)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (key_prefix) DO UPDATE
             SET key_hash = EXCLUDED.key_hash,
                 label = EXCLUDED.label,
                 revoked_at = NULL`,
          [tenantId, tenant.deterministicPrefix, keyHash, tenant.label],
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
        issuedKeys.push({
          tenant: tenant.name,
          label: tenant.label,
          apiKey: rawKey,
          threadId,
        });
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    console.log(JSON.stringify({ event: 'seed_complete', tenants: issuedKeys.length }));
    for (const entry of issuedKeys) {
      console.log(
        JSON.stringify({
          event: 'seed_tenant',
          tenant: entry.tenant,
          label: entry.label,
          threadId: entry.threadId,
        }),
      );
    }
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(JSON.stringify({ event: 'seed_failed', error: String(err) }));
  process.exit(1);
});
