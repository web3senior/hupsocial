-- Stock Baskets (/stocks): a theme brief, the researched basket of tokenized stocks it produced,
-- and every swap made through it. lib/stocks/schema.js creates the same tables on first use, so
-- this is for running ahead of the deploy. Holdings are never stored: they are read onchain.

CREATE TABLE IF NOT EXISTS stock_baskets (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner              CHAR(42)      NOT NULL,
  issuer             VARCHAR(16)   NOT NULL,
  chain_id           INT UNSIGNED  NOT NULL,
  name               VARCHAR(80)   NOT NULL,
  brief_json         JSON          NOT NULL,
  targets_json       JSON          NOT NULL,
  research_json      JSON          NOT NULL,
  status             ENUM('proposed', 'active', 'archived') NOT NULL DEFAULT 'proposed',
  is_public          TINYINT(1)    NOT NULL DEFAULT 1,
  copied_from        BIGINT UNSIGNED NULL,
  cash_usd           DECIMAL(18,2) NOT NULL DEFAULT 0,
  drift_bps          INT UNSIGNED  NULL,
  needs_rebalance    TINYINT(1)    NOT NULL DEFAULT 0,
  last_checked_at    DATETIME      NULL,
  next_check_at      DATETIME      NULL,
  last_rebalanced_at DATETIME      NULL,
  created_at         TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_stock_baskets_owner (owner, status),
  KEY idx_stock_baskets_due (status, next_check_at),
  KEY idx_stock_baskets_public (is_public, status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Stock Baskets: a theme brief, its researched targets and rebalance state';

CREATE TABLE IF NOT EXISTS stock_basket_trades (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  basket_id   BIGINT UNSIGNED NOT NULL,
  owner       CHAR(42)      NOT NULL,
  chain_id    INT UNSIGNED  NOT NULL,
  tx_hash     CHAR(66)      NOT NULL,
  side        ENUM('buy', 'sell') NOT NULL,
  token       CHAR(42)      NOT NULL,
  usd         DECIMAL(18,2) NOT NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_basket_trades_tx (tx_hash, token),
  KEY idx_stock_basket_trades_basket (basket_id, created_at),
  CONSTRAINT fk_stock_basket_trades_basket FOREIGN KEY (basket_id) REFERENCES stock_baskets (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Stock Baskets: every confirmed swap made through a basket';
