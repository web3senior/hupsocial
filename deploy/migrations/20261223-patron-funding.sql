-- Run after 20261222-patrons.sql. Historical receipts without a price
-- remain in the admin ledger. Never use today's rate to value old transfers.
CREATE TABLE IF NOT EXISTS patron_quotes (
  id CHAR(32) PRIMARY KEY,
  wallet CHAR(42) NOT NULL,
  network_id BIGINT UNSIGNED NOT NULL,
  treasury CHAR(42) NOT NULL,
  amount_wei VARCHAR(78) NOT NULL,
  usd_cents BIGINT UNSIGNED NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  INDEX (created_at)
);

CREATE TABLE IF NOT EXISTS patron_visibility (
  wallet CHAR(42) PRIMARY KEY,
  is_public BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS patron_funding (
  id TINYINT UNSIGNED PRIMARY KEY,
  goal_cents BIGINT UNSIGNED NOT NULL DEFAULT 0
);

ALTER TABLE patron_contributions
  ADD COLUMN IF NOT EXISTS usd_cents BIGINT UNSIGNED NULL,
  ADD COLUMN IF NOT EXISTS quote_id CHAR(32) NULL,
  ADD UNIQUE INDEX IF NOT EXISTS patron_quote_once (quote_id);
