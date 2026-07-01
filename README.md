# Thread Messages Service

A standalone NestJS + Postgres service exposing one authenticated endpoint to fetch cursor-paginated messages for a thread, with strict tenant isolation enforced at the SQL query layer.

## One-command run

```bash
docker compose up --build
```

The API listens on `http://localhost:3000`. Migrations and seed data run automatically on startup.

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

## Authentication

Unauthenticated requests receive **401 Unauthorized**.

Auth uses **Bearer API keys** (`Authorization: Bearer tmk_<prefix>_<secret>`). Keys are stored as SHA-256 hashes; only the prefix is indexed for lookup. The authenticated tenant is derived solely from the validated key — never from request parameters.

## Tenant isolation

Isolation is enforced in three layers:

1. **Auth boundary** — every request resolves to a single `tenant_id` from the API key.
2. **Existence check** — `threadExistsForTenant(threadId, tenantId)` verifies the thread belongs to the authenticated tenant before any message query runs.
3. **Query boundary** — all message fetches include `WHERE m.tenant_id = $authenticatedTenantId AND m.thread_id = $threadId`, with an `INNER JOIN` on `threads` matching both `id` and `tenant_id`.

Cross-tenant access returns **404 Not Found** (same as a missing thread) to avoid leaking whether a thread id exists in another tenant. The integration test proves tenant A cannot read tenant B's thread.

Database-level defense: a composite foreign key on `messages(thread_id, tenant_id)` references `threads(id, tenant_id)`, preventing orphan or cross-tenant message rows even if application code regresses.

## Non-existent threads

Requests for unknown thread ids (or threads outside the authenticated tenant) return **404** with a structured JSON body including `requestId`.

## Structured logging

Failed requests emit a single JSON log line with:

- `requestId` (from `X-Request-Id` header or generated UUID)
- `tenantId` / `tenantName` (when authenticated)
- `outcome` (e.g. `unauthenticated`, `thread_not_found`, `bad_request`)
- `httpStatus`
- `threadId` when applicable

No message bodies, API keys, or other secrets are logged.

## Integration tests

Start Postgres (or use the compose stack), then:

```bash
export DATABASE_URL=postgres://thread_messages:thread_messages@localhost:5432/thread_messages
npm install
npm run test:integration
```

The suite includes the required tenant isolation boundary test.

## Migrations

SQL migrations live in `migrations/` with explicit up/down files. They are **not** ORM auto-sync.

```bash
npm run build
DATABASE_URL=... node dist/database/migrate.js up
DATABASE_URL=... node dist/database/migrate.js down
```

## Tradeoff

**404 for both missing and cross-tenant threads** — this prioritizes anti-enumeration over explicit 403 semantics. With more time, I would add internal audit metrics distinguishing the two cases (without exposing that distinction to clients) and introduce key rotation / scoped keys per environment with a small admin CLI.
