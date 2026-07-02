import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { Pool } from 'pg';

// Resolves to <repo>/migrations from both src/ (ts-jest) and dist/ (compiled).
const MIGRATIONS_DIR = join(__dirname, '../../migrations');

function listMigrations(): string[] {
  return readdirSync(MIGRATIONS_DIR)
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

/** Applies all pending migrations, each in its own transaction. Returns applied versions. */
export async function migrateUp(pool: Pool): Promise<string[]> {
  const applied = await getAppliedVersions(pool);
  const pending = listMigrations().filter((v) => !applied.has(v));
  const appliedNow: string[] = [];

  for (const version of pending) {
    const sql = readFileSync(join(MIGRATIONS_DIR, `${version}.up.sql`), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (version) VALUES ($1)',
        [version],
      );
      await client.query('COMMIT');
      appliedNow.push(version);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  return appliedNow;
}

/** Reverts the most recently applied migration. Returns its version, or null if none applied. */
export async function migrateDown(pool: Pool): Promise<string | null> {
  const applied = await getAppliedVersions(pool);
  const versions = listMigrations()
    .filter((v) => applied.has(v))
    .reverse();

  if (versions.length === 0) {
    return null;
  }

  const version = versions[0];
  const sql = readFileSync(join(MIGRATIONS_DIR, `${version}.down.sql`), 'utf8');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('DELETE FROM schema_migrations WHERE version = $1', [
      version,
    ]);
    await client.query('COMMIT');
    return version;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
