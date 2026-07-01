import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { execSync } from 'child_process';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module';

const ACME_API_KEY =
  'tmk_acme0000_acme_demo_secret_key_do_not_use_in_prod';
const GLOBEX_API_KEY =
  'tmk_glob0000_globex_demo_secret_key_do_not_use_in_prod';

describe('Tenant isolation (integration)', () => {
  let app: INestApplication;
  let pool: Pool;

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL must be set for integration tests');
    }

    execSync('npm run build', { stdio: 'inherit' });
    execSync('node dist/database/migrate.js up', { stdio: 'inherit' });
    execSync('node dist/database/seed.js', { stdio: 'inherit' });

    pool = new Pool({ connectionString: process.env.DATABASE_URL });

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  }, 30000);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
  }, 30000);

  it('denies tenant A from fetching tenant B thread at the query boundary', async () => {
    const globexThread = await pool.query<{ id: string }>(
      `SELECT t.id
       FROM threads t
       INNER JOIN tenants tn ON tn.id = t.tenant_id
       WHERE tn.name = 'Globex Industries'
       LIMIT 1`,
    );

    const globexThreadId = globexThread.rows[0]?.id;
    expect(globexThreadId).toBeDefined();

    const response = await request(app.getHttpServer())
      .get(`/threads/${globexThreadId}/messages`)
      .set('Authorization', `Bearer ${ACME_API_KEY}`)
      .set('X-Request-Id', 'integration-tenant-boundary');

    expect(response.status).toBe(404);
    expect(response.body.statusCode).toBe(404);
    expect(response.body.requestId).toBe('integration-tenant-boundary');
    expect(response.body.message).toMatch(/not found/i);
  });

  it('returns 401 for unauthenticated requests', async () => {
    const response = await request(app.getHttpServer()).get(
      '/threads/00000000-0000-4000-8000-000000000001/messages',
    );

    expect(response.status).toBe(401);
    expect(response.body.statusCode).toBe(401);
  });

  it('returns messages in ascending order with newest at the bottom', async () => {
    const acmeThread = await pool.query<{ id: string }>(
      `SELECT t.id
       FROM threads t
       INNER JOIN tenants tn ON tn.id = t.tenant_id
       WHERE tn.name = 'Acme Corp'
       LIMIT 1`,
    );
    const threadId = acmeThread.rows[0]?.id;

    const response = await request(app.getHttpServer())
      .get(`/threads/${threadId}/messages`)
      .set('Authorization', `Bearer ${ACME_API_KEY}`);

    expect(response.status).toBe(200);
    expect(response.body.messages.length).toBeGreaterThan(0);

    const timestamps = response.body.messages.map((m: { createdAt: string }) =>
      Date.parse(m.createdAt),
    );
    const sorted = [...timestamps].sort((a, b) => a - b);
    expect(timestamps).toEqual(sorted);
  });

  it('handles empty thread state', async () => {
    const client = await pool.connect();
    let emptyThreadId: string | undefined;

    try {
      await client.query('BEGIN');
      const tenant = await client.query<{ id: string }>(
        "SELECT id FROM tenants WHERE name = 'Acme Corp'",
      );
      const insert = await client.query<{ id: string }>(
        `INSERT INTO threads (tenant_id, title)
         VALUES ($1, 'Empty thread for test')
         RETURNING id`,
        [tenant.rows[0].id],
      );
      emptyThreadId = insert.rows[0].id;
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }

    const response = await request(app.getHttpServer())
      .get(`/threads/${emptyThreadId}/messages`)
      .set('Authorization', `Bearer ${ACME_API_KEY}`);

    expect(response.status).toBe(200);
    expect(response.body.messages).toEqual([]);
    expect(response.body.pagination.hasMore).toBe(false);
    expect(response.body.pagination.nextCursor).toBeNull();
  });
});
