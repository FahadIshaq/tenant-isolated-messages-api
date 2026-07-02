-- Migration: 001_init (down)
-- Reverts core schema.
--
-- The pgcrypto extension is intentionally left installed: other schemas may
-- depend on it, and dropping extensions is riskier than leaving them in place.

DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS threads;
DROP TABLE IF EXISTS api_keys;
DROP TABLE IF EXISTS tenants;
