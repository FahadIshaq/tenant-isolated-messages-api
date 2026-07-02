import { Pool } from 'pg';
import { emitJsonLog } from '../common/json-logger';
import { migrateDown, migrateUp } from './migration-runner';

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const direction = process.argv[2] ?? 'up';
  const pool = new Pool({ connectionString: databaseUrl });

  try {
    if (direction === 'up') {
      const applied = await migrateUp(pool);
      for (const version of applied) {
        emitJsonLog({ level: 'info', event: 'migration_applied', version });
      }
      if (applied.length === 0) {
        emitJsonLog({ level: 'info', event: 'migration_up_noop' });
      }
    } else if (direction === 'down') {
      const reverted = await migrateDown(pool);
      emitJsonLog(
        reverted
          ? { level: 'info', event: 'migration_reverted', version: reverted }
          : { level: 'info', event: 'migration_down_noop' },
      );
    } else {
      throw new Error(`Unknown direction: ${direction}. Use "up" or "down".`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  emitJsonLog({ level: 'error', event: 'migration_failed', reason: String(err) });
  process.exit(1);
});
