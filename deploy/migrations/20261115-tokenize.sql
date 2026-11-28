-- Tokenize (/tokenize): tickets checked in at the door, and burned tokens waiting to be shipped or
-- served. lib/tokenize/schema.js creates the same tables on first use; this runs ahead of the
-- deploy. Shipping details are never stored: holders send them in an encrypted DM.

CREATE TABLE IF NOT EXISTS tokenize_checkins (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chain_id     INT UNSIGNED  NOT NULL,
  drop_id      BIGINT UNSIGNED NOT NULL,
  collection   CHAR(42)      NOT NULL,
  holder       CHAR(42)      NOT NULL,
  token_key    VARCHAR(80)   NOT NULL DEFAULT '',
  checked_by   CHAR(42)      NOT NULL,
  created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_tokenize_checkins_drop (chain_id, drop_id, holder),
  KEY idx_tokenize_checkins_token (chain_id, drop_id, token_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Tokenize: tickets scanned at the door';

CREATE TABLE IF NOT EXISTS tokenize_redemptions (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  chain_id     INT UNSIGNED  NOT NULL,
  drop_id      BIGINT UNSIGNED NOT NULL,
  collection   CHAR(42)      NOT NULL,
  holder       CHAR(42)      NOT NULL,
  tx_hash      CHAR(66)      NOT NULL,
  redeemed     VARCHAR(255)  NOT NULL,
  status       ENUM('pending', 'fulfilled') NOT NULL DEFAULT 'pending',
  fulfilled_at DATETIME      NULL,
  created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_tokenize_redemptions_tx (chain_id, tx_hash),
  KEY idx_tokenize_redemptions_drop (chain_id, drop_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Tokenize: burned tokens waiting to be shipped or served';
