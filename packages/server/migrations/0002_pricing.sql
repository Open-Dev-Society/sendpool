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
