-- Migration: 001_init (down)
-- Reverts core schema.

DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS threads;
DROP TABLE IF EXISTS api_keys;
DROP TABLE IF EXISTS tenants;
