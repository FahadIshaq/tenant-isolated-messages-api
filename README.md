# Thread Messages Service

A standalone NestJS + Postgres service exposing one authenticated endpoint to fetch cursor-paginated messages for a thread, with strict tenant isolation enforced at the SQL query layer.

## One-command run

```bash
docker compose up --build
```

The API listens on `http://localhost:3000`. Migrations and seed data run automatically on startup. The container runs as a non-root user and exposes an unauthenticated `GET /healthz` probe (returns `{"status":"ok"}` when the database is reachable) used by the Docker `HEALTHCHECK`.

### Demo credentials

| Tenant | API key |
|--------|---------|
| Acme Corp | `tmk_acme0000_acme_demo_secret_key_do_not_use_in_prod` |
| Globex Industries | `tmk_glob0000_globex_demo_secret_key_do_not_use_in_prod` |

Find a thread id after startup:

```bash
docker compose exec postgres psql -U thread_messages -d thread_messages -c \
  "SELECT t.id, tn.name, t.title FROM threads t JOIN tenants tn ON tn.id = t.tenant_id;"
```

### Example request

```bash
curl -s \
  -H "Authorization: Bearer tmk_acme0000_acme_demo_secret_key_do_not_use_in_prod" \
  -H "X-Request-Id: demo-req-1" \
  "http://localhost:3000/threads/<thread-id>/messages?limit=20" | jq
```

Response shape:

```json
{
  "threadId": "...",
  "messages": [
    { "id": "...", "body": "...", "createdAt": "..." }
  ],
  "pagination": {
    "nextCursor": "...",
    "hasMore": false
  }
}
```

Messages are returned in ascending chronological order (oldest first, newest at the bottom). Without a cursor, the most recent page is returned. Pass `cursor` from `pagination.nextCursor` to load older messages.

Pagination rules:

- `limit` must be an integer between 1 and 100 (default 20); anything else is a 400.
- Cursors are opaque, bound to the thread they were issued for, and rejected with a 400 if replayed against a different thread.

## Authentication

Unauthenticated requests receive **401 Unauthorized**.

Auth uses **Bearer API keys** (`Authorization: Bearer tmk_<prefix>_<secret>`). Keys are stored as SHA-256 hashes. Lookup happens by key prefix only; the digest comparison runs in application code via `crypto.timingSafeEqual`. The authenticated tenant is derived solely from the validated key — never from request parameters.

## Tenant isolation

Isolation is enforced in three layers:

1. **Auth boundary** — every request resolves to a single `tenant_id` from the API key.
2. **Existence check** — `threadExistsForTenant(threadId, tenantId)` verifies the thread belongs to the authenticated tenant before any message query runs.
3. **Query boundary** — all message fetches include `WHERE m.tenant_id = $authenticatedTenantId AND m.thread_id = $threadId`, with an `INNER JOIN` on `threads` matching both `id` and `tenant_id`.

Cross-tenant access returns **404 Not Found** (same as a missing thread) to avoid leaking whether a thread id exists in another tenant. The integration test proves tenant A cannot read tenant B's thread, alongside a positive control proving tenant B can read its own.

Database-level defense: a composite foreign key on `messages(thread_id, tenant_id)` references `threads(id, tenant_id)`, preventing orphan or cross-tenant message rows even if application code regresses.

## Non-existent threads

Requests for unknown thread ids (or threads outside the authenticated tenant) return **404** with a structured JSON body including `requestId`.

## Structured logging

Every log line — application and framework — is a single JSON object written to stdout, parseable by any log aggregator:

```json
{"timestamp":"2026-07-02T08:00:00.000Z","level":"warn","event":"http_request_failed","requestId":"demo-req-1","tenantId":"...","tenantName":"Acme Corp","outcome":"thread_not_found","httpStatus":404,"threadId":"...","reason":"Thread not found"}
```

A catch-all exception filter guarantees this line exists for **every** failed request, including unexpected 500s (stack traces are logged, never returned to clients). Fields:

- `requestId` — from `X-Request-Id` (validated: max 128 chars, `[A-Za-z0-9._-]`) or a generated UUID
- `tenantId` / `tenantName` — when authenticated
- `outcome` — `unauthenticated`, `thread_not_found`, `bad_request`, `internal_error`
- `httpStatus`, `threadId` when applicable

No message bodies, API keys, or other secrets are logged.

## Integration tests

Start Postgres (or use the compose stack), then:

```bash
export DATABASE_URL=postgres://thread_messages:thread_messages@localhost:5432/thread_messages
npm install
npm run test:integration
```

The suite covers: the required tenant isolation boundary (cross-tenant 404), a positive control (own-tenant 200), unauthenticated 401, nonexistent thread 404, newest-at-bottom ordering, empty thread state, cursor pagination across pages, cross-thread cursor rejection, and invalid limit rejection. Tests apply migrations and seed directly (no shelling out) and clean up the rows they create.

## Migrations

SQL migrations live in `migrations/` with explicit up/down files. They are **not** ORM auto-sync. Each migration runs in a transaction and is tracked in a `schema_migrations` ledger.

```bash
npm run build
DATABASE_URL=... node dist/database/migrate.js up
DATABASE_URL=... node dist/database/migrate.js down   # reverts one version
```

## Operational notes

- The pg pool is bounded (max 10) with connection and statement timeouts, and an error handler so an errored idle client cannot crash the process.
- `enableShutdownHooks()` ensures SIGTERM (Docker stop) closes the pool cleanly.
- The Docker build uses `npm ci` against the committed lockfile for reproducible builds.

## Tradeoff

**404 for both missing and cross-tenant threads** — this prioritizes anti-enumeration over explicit 403 semantics. With more time, I would add internal audit metrics distinguishing the two cases (without exposing that distinction to clients), introduce key rotation / scoped keys per environment with a small admin CLI, and switch message ids to UUIDv7 so the pagination tiebreak follows true insertion order.
