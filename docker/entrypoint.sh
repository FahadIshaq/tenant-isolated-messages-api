#!/bin/sh
set -e

echo '{"event":"entrypoint_start"}'

until node -e "
const { Client } = require('pg');
const client = new Client({ connectionString: process.env.DATABASE_URL });
client.connect()
  .then(() => client.end())
  .then(() => process.exit(0))
  .catch(() => process.exit(1));
"; do
  echo '{"event":"waiting_for_postgres"}'
  sleep 2
done

node dist/database/migrate.js up
node dist/database/seed.js

exec node dist/main.js
