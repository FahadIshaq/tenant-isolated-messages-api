import { Pool } from 'pg';
import { emitJsonLog } from '../common/json-logger';
import { seedDatabase } from './seeding';

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    const results = await seedDatabase(pool);
    emitJsonLog({ level: 'info', event: 'seed_complete', tenants: results.length });
    for (const entry of results) {
      emitJsonLog({
        level: 'info',
        event: 'seed_tenant',
        tenant: entry.tenant,
        label: entry.label,
        threadId: entry.threadId,
      });
    }
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  emitJsonLog({ level: 'error', event: 'seed_failed', reason: String(err) });
  process.exit(1);
});
