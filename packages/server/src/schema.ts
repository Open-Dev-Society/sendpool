export const SCHEMA = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS providers (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  secrets_enc TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 100,
  cost_per_thousand REAL NOT NULL DEFAULT 0,
  daily_limit INTEGER,
  monthly_limit INTEGER,
  cooldown_until TEXT,
  last_error TEXT,
  last_error_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quota_counters (
  provider_id TEXT NOT NULL,
  period TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (provider_id, period)
);

CREATE TABLE IF NOT EXISTS sends (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT,
  request_id TEXT,
  status TEXT NOT NULL,
  provider_id TEXT,
  provider_message_id TEXT,
  message_ids TEXT,
  from_addr TEXT NOT NULL,
  to_json TEXT NOT NULL,
  cc_json TEXT NOT NULL DEFAULT '[]',
  bcc_json TEXT NOT NULL DEFAULT '[]',
  subject TEXT NOT NULL,
  tags_json TEXT NOT NULL DEFAULT '[]',
  strategy TEXT,
  error TEXT,
  attempts_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS sends_idempotency_key ON sends (idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS sends_created_at ON sends (created_at);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  send_id TEXT,
  type TEXT NOT NULL,
  provider_id TEXT,
  provider_message_id TEXT,
  email TEXT,
  reason TEXT,
  payload_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS events_send_id ON events (send_id);

CREATE TABLE IF NOT EXISTS suppressions (
  email TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  source_provider TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS routes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  strategy TEXT NOT NULL,
  provider_ids_json TEXT,
  tag TEXT,
  from_domain TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  secret TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_status INTEGER,
  last_error TEXT,
  last_delivery_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

/** Version 2: prices. Same text as migrations/0002_pricing.sql. */
export const PRICING = `
-- Side tables, not ALTER TABLE. SQLite and D1 have no ADD COLUMN IF NOT EXISTS, and
-- both wrangler and the server may run this, so each statement is safe to repeat.
CREATE TABLE IF NOT EXISTS provider_pricing (
  provider_id TEXT PRIMARY KEY,
  cost_micros BIGINT,
  included_monthly BIGINT
);

CREATE TABLE IF NOT EXISTS send_prices (
  send_id TEXT PRIMARY KEY,
  price_micros BIGINT,
  free_emails BIGINT NOT NULL
);

-- Through TEXT because REAL is 4 bytes in Postgres, where 123.45 would become 123.449997.
INSERT INTO provider_pricing (provider_id, cost_micros)
SELECT id, CAST(ROUND(CAST(CAST(cost_per_thousand AS TEXT) AS NUMERIC) * 1000000) AS BIGINT) FROM providers
WHERE NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 2)
ON CONFLICT (provider_id) DO NOTHING;

INSERT INTO schema_migrations (version, applied_at) VALUES (2, CURRENT_TIMESTAMP)
ON CONFLICT (version) DO NOTHING;
`;
