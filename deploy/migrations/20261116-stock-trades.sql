-- Stocks (/stocks): trades made from a stock's own page, written only after the receipt is read
-- onchain (lib/stocks/trades.js). Basket trades stay in stock_basket_trades. lib/stocks/schema.js
-- creates the same table on first use, so this is for running ahead of the deploy.

CREATE TABLE IF NOT EXISTS stock_trades (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner       CHAR(42)      NOT NULL,
  chain_id    INT UNSIGNED  NOT NULL,
  tx_hash     CHAR(66)      NOT NULL,
  side        ENUM('buy', 'sell') NOT NULL,
  token       CHAR(42)      NOT NULL,
  ticker      VARCHAR(12)   NOT NULL,
  shares      DECIMAL(36,18) NOT NULL,
  usd         DECIMAL(18,2) NOT NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_stock_trades_tx (tx_hash, token),
  KEY idx_stock_trades_owner (owner, created_at),
  KEY idx_stock_trades_owner_ticker (owner, ticker, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Stocks: trades made from a stock page, verified onchain';
