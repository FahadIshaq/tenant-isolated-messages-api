import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { migrateUp } from '../../src/database/migration-runner';
import { seedDatabase } from '../../src/database/seeding';

const ACME_API_KEY = 'tmk_acme0000_acme_demo_secret_key_do_not_use_in_prod';
const GLOBEX_API_KEY = 'tmk_glob0000_globex_demo_secret_key_do_not_use_in_prod';
const EMPTY_THREAD_TITLE = 'Empty thread for test';

describe('Tenant isolation (integration)', () => {
  let app: INestApplication;
  let pool: Pool;
  let acmeThreadId: string;
  let globexThreadId: string;

  async function threadIdForTenant(tenantName: string): Promise<string> {
    const result = await pool.query<{ id: string }>(
      `SELECT t.id
       FROM threads t
       INNER JOIN tenants tn ON tn.id = t.tenant_id
       WHERE tn.name = $1 AND t.title <> $2
       LIMIT 1`,
      [tenantName, EMPTY_THREAD_TITLE],
    );
    const id = result.rows[0]?.id;
    if (!id) {
      throw new Error(`No seeded thread for tenant ${tenantName}`);
    }
    return id;
  }

  beforeAll(async () => {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL must be set for integration tests');
    }

    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    await migrateUp(pool);
    await seedDatabase(pool);

    acmeThreadId = await threadIdForTenant('Acme Corp');
    globexThreadId = await threadIdForTenant('Globex Industries');

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  }, 30000);

  afterAll(async () => {
    await pool.query('DELETE FROM threads WHERE title = $1', [
      EMPTY_THREAD_TITLE,
    ]);
    await app?.close();
    await pool?.end();
  }, 30000);

  it('denies tenant A from fetching tenant B thread at the query boundary', async () => {
    const response = await request(app.getHttpServer())
      .get(`/threads/${globexThreadId}/messages`)
      .set('Authorization', `Bearer ${ACME_API_KEY}`)
      .set('X-Request-Id', 'integration-tenant-boundary');

    expect(response.status).toBe(404);
    expect(response.body.statusCode).toBe(404);
    expect(response.body.requestId).toBe('integration-tenant-boundary');
    expect(response.body.message).toMatch(/not found/i);
  });

  it('allows a tenant to fetch its own thread (positive control)', async () => {
    const response = await request(app.getHttpServer())
      .get(`/threads/${globexThreadId}/messages`)
      .set('Authorization', `Bearer ${GLOBEX_API_KEY}`);

    expect(response.status).toBe(200);
    expect(response.body.threadId).toBe(globexThreadId);
    expect(response.body.messages.length).toBeGreaterThan(0);
  });

  it('returns 401 for unauthenticated requests', async () => {
    const response = await request(app.getHttpServer()).get(
      '/threads/00000000-0000-4000-8000-000000000001/messages',
    );

    expect(response.status).toBe(401);
    expect(response.body.statusCode).toBe(401);
  });

  it('returns 404 for a thread that does not exist in any tenant', async () => {
    const response = await request(app.getHttpServer())
      .get('/threads/00000000-0000-4000-8000-000000000001/messages')
      .set('Authorization', `Bearer ${ACME_API_KEY}`);

    expect(response.status).toBe(404);
  });

  it('returns messages in ascending order with newest at the bottom', async () => {
    const response = await request(app.getHttpServer())
      .get(`/threads/${acmeThreadId}/messages`)
      .set('Authorization', `Bearer ${ACME_API_KEY}`);

    expect(response.status).toBe(200);
    expect(response.body.messages.length).toBeGreaterThan(0);

    const timestamps = response.body.messages.map((m: { createdAt: string }) =>
      Date.parse(m.createdAt),
    );
    const sorted = [...timestamps].sort((a, b) => a - b);
    expect(timestamps).toEqual(sorted);
  });

  it('rejects a cursor issued for a different thread', async () => {
    const firstPage = await request(app.getHttpServer())
      .get(`/threads/${acmeThreadId}/messages?limit=1`)
      .set('Authorization', `Bearer ${ACME_API_KEY}`);

    expect(firstPage.status).toBe(200);
    const cursor = firstPage.body.pagination.nextCursor;
    expect(cursor).toBeTruthy();

    const emptyThread = await pool.query<{ id: string }>(
      `INSERT INTO threads (tenant_id, title)
       SELECT tenant_id, $1 FROM threads WHERE id = $2
       RETURNING id`,
      [EMPTY_THREAD_TITLE, acmeThreadId],
    );

    const response = await request(app.getHttpServer())
      .get(`/threads/${emptyThread.rows[0].id}/messages?cursor=${cursor}`)
      .set('Authorization', `Bearer ${ACME_API_KEY}`);

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/cursor/i);
  });

  it('rejects an invalid limit', async () => {
    const response = await request(app.getHttpServer())
      .get(`/threads/${acmeThreadId}/messages?limit=0`)
      .set('Authorization', `Bearer ${ACME_API_KEY}`);

    expect(response.status).toBe(400);
  });

  it('handles empty thread state', async () => {
    const insert = await pool.query<{ id: string }>(
      `INSERT INTO threads (tenant_id, title)
       SELECT tenant_id, $1 FROM threads WHERE id = $2
       RETURNING id`,
      [EMPTY_THREAD_TITLE, acmeThreadId],
    );
    const emptyThreadId = insert.rows[0].id;

    const response = await request(app.getHttpServer())
      .get(`/threads/${emptyThreadId}/messages`)
      .set('Authorization', `Bearer ${ACME_API_KEY}`);

    expect(response.status).toBe(200);
    expect(response.body.messages).toEqual([]);
    expect(response.body.pagination.hasMore).toBe(false);
    expect(response.body.pagination.nextCursor).toBeNull();
  });

  it('paginates with a cursor and keeps ascending order across pages', async () => {
    const firstPage = await request(app.getHttpServer())
      .get(`/threads/${acmeThreadId}/messages?limit=2`)
      .set('Authorization', `Bearer ${ACME_API_KEY}`);

    expect(firstPage.status).toBe(200);
    expect(firstPage.body.pagination.hasMore).toBe(true);

    const secondPage = await request(app.getHttpServer())
      .get(
        `/threads/${acmeThreadId}/messages?limit=2&cursor=${firstPage.body.pagination.nextCursor}`,
      )
      .set('Authorization', `Bearer ${ACME_API_KEY}`);

    expect(secondPage.status).toBe(200);
    expect(secondPage.body.messages.length).toBeGreaterThan(0);

    // Every message on the older page precedes every message on the newer page.
    const newestOfSecond = Date.parse(
      secondPage.body.messages[secondPage.body.messages.length - 1].createdAt,
    );
    const oldestOfFirst = Date.parse(firstPage.body.messages[0].createdAt);
    expect(newestOfSecond).toBeLessThanOrEqual(oldestOfFirst);
  });
});
