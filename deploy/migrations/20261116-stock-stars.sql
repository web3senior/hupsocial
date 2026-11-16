-- Stocks (/stocks): the tickers each wallet starred, listed first in the market. lib/stocks/schema.js
-- creates the same table on first use, so this is for running ahead of the deploy.

CREATE TABLE IF NOT EXISTS stock_stars (
  owner       CHAR(42)      NOT NULL,
  ticker      VARCHAR(12)   NOT NULL,
  created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (owner, ticker)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Stocks: the tickers each wallet starred';
