#!/usr/bin/env bash
set -euo pipefail

export DATABASE_URL="${DATABASE_URL:-postgres://thread_messages:thread_messages@localhost:5432/thread_messages}"

docker compose up -d postgres

echo "Waiting for Postgres..."
until docker compose exec -T postgres pg_isready -U thread_messages -d thread_messages >/dev/null 2>&1; do
  sleep 1
done

npm install
npm run build
npm run test:integration
