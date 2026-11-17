-- Up or Down (/predict/updown): the cidex updown-keeper writes both tables and creates them on
-- first start, so this is for running ahead of the deploy. Rounds, stakes and settlement prices
-- live onchain in HupUpDown; these only feed the live chart and keep the audit trail.

CREATE TABLE IF NOT EXISTS updown_prices (
  symbol        VARCHAR(12)      NOT NULL,
  sampled_at    BIGINT UNSIGNED  NOT NULL COMMENT 'unix ms',
  price         DECIMAL(30,8)    NOT NULL,
  source_count  TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (symbol, sampled_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Up or Down: 2s agreed spot prices for the live chart, kept two hours';

CREATE TABLE IF NOT EXISTS updown_boundaries (
  chain_id       INT UNSIGNED      NOT NULL,
  market_id      INT UNSIGNED      NOT NULL,
  epoch          BIGINT UNSIGNED   NOT NULL,
  symbol         VARCHAR(12)       NOT NULL,
  duration       INT UNSIGNED      NOT NULL,
  boundary_at    BIGINT UNSIGNED   NOT NULL COMMENT 'unix seconds, epoch * duration',
  price          DECIMAL(30,8)     NULL,
  price_raw      VARCHAR(40)       NULL COMMENT '8-decimal integer sent onchain',
  sample_count   SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  sources_json   MEDIUMTEXT        NULL COMMENT 'exact payload hashed into sourcesHash',
  sources_hash   CHAR(66)          NULL,
  tx_hash        CHAR(66)          NULL,
  status         ENUM('posted','rejected','skipped','failed') NOT NULL,
  reject_reason  TINYINT UNSIGNED  NULL,
  note           VARCHAR(255)      NULL,
  created_at     TIMESTAMP         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP         NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (chain_id, market_id, epoch),
  KEY idx_symbol_time (symbol, boundary_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Up or Down: every boundary price the keeper posted or skipped, with its audit payload';

-- Comments under each market (lib/updown/comments.js creates it on first use too). Authors are
-- chat_users rows: the same wallet sign-in as Hup chat and launchpad coin comments.
CREATE TABLE IF NOT EXISTS updown_comments (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  market_id   INT UNSIGNED    NOT NULL COMMENT 'HupUpDown market id on LUKSO',
  author_id   INT UNSIGNED    NOT NULL,
  parent_id   BIGINT UNSIGNED NULL,
  body        TEXT            NOT NULL,
  created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  deleted_at  DATETIME(3)     NULL,
  PRIMARY KEY (id),
  KEY idx_updown_comments_market (market_id, parent_id, id),
  KEY idx_updown_comments_author (author_id, created_at),
  CONSTRAINT fk_updown_comments_author FOREIGN KEY (author_id) REFERENCES chat_users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Up or Down: comments under each market';

-- Monthly pot payouts: one row per month and rank, recorded by the admin after paying (lib/updown/leaderboard.js)
CREATE TABLE IF NOT EXISTS updown_monthly_payouts (
  month      CHAR(7)          NOT NULL,
  `rank`     TINYINT UNSIGNED NOT NULL,
  account    VARCHAR(42)      NOT NULL,
  amount     DECIMAL(65,0)    NOT NULL,
  tx_hash    VARCHAR(66)      NOT NULL,
  paid_at    DATETIME(3)      NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (month, `rank`),
  UNIQUE KEY uq_updown_monthly_payouts_tx (tx_hash)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
