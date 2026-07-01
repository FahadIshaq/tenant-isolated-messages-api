import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';

const MIGRATIONS_DIR = join(__dirname, '../../migrations');

function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is required');
  }
  return url;
}

function listMigrations(): string[] {
  const files = readdirSync(MIGRATIONS_DIR);
  return files
    .filter((f) => f.endsWith('.up.sql'))
    .map((f) => f.replace('.up.sql', ''))
    .sort();
}

async function getAppliedVersions(pool: Pool): Promise<Set<string>> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version     TEXT PRIMARY KEY,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const result = await pool.query<{ version: string }>(
    'SELECT version FROM schema_migrations ORDER BY version',
  );
  return new Set(result.rows.map((r) => r.version));
}

async function migrateUp(pool: Pool): Promise<void> {
  const applied = await getAppliedVersions(pool);
  const pending = listMigrations().filter((v) => !applied.has(v));

  for (const version of pending) {
    const sql = readFileSync(
      join(MIGRATIONS_DIR, `${version}.up.sql`),
      'utf8',
    );
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (version) VALUES ($1)',
        [version],
      );
      await client.query('COMMIT');
      console.log(JSON.stringify({ event: 'migration_applied', version }));
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }
}

async function migrateDown(pool: Pool): Promise<void> {
  const applied = await getAppliedVersions(pool);
  const versions = listMigrations().filter((v) => applied.has(v)).reverse();

  if (versions.length === 0) {
    console.log(JSON.stringify({ event: 'migration_down_noop' }));
    return;
  }

  const version = versions[0];
  const sql = readFileSync(
    join(MIGRATIONS_DIR, `${version}.down.sql`),
    'utf8',
  );
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('DELETE FROM schema_migrations WHERE version = $1', [
      version,
    ]);
    await client.query('COMMIT');
    console.log(JSON.stringify({ event: 'migration_reverted', version }));
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  const direction = process.argv[2] ?? 'up';
  const pool = new Pool({ connectionString: getDatabaseUrl() });

  try {
    if (direction === 'up') {
      await migrateUp(pool);
    } else if (direction === 'down') {
      await migrateDown(pool);
    } else {
      throw new Error(`Unknown direction: ${direction}. Use "up" or "down".`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((err: unknown) => {
  console.error(JSON.stringify({ event: 'migration_failed', error: String(err) }));
  process.exit(1);
});
