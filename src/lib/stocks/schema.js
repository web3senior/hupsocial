/**
 * @file lib/stocks/schema.js
 * @description The Stock Baskets tables, created on first use like the launchpad's. Server-only.
 * deploy/migrations/20261114-stock-baskets.sql carries the same statements for a hand migration.
 *
 * A basket's stock holdings are never stored: they are the owner's wallet balances of the
 * basket's tokens, read from the chain whenever they're needed. Its cash reserve is a ledger
 * instead (`cash_usd`), because the issuer's stablecoin in that wallet is not all basket money —
 * the ledger rises with sells and falls with buys, and is shown capped at the wallet's balance.
 * That is also why an owner has one active basket per issuer: two would read the same balances.
 */

import pool from '@/lib/db'

export const BASKET_TABLES = [
  `CREATE TABLE IF NOT EXISTS stock_baskets (
    id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    owner              CHAR(42)      NOT NULL,
    issuer             VARCHAR(16)   NOT NULL,
    chain_id           INT UNSIGNED  NOT NULL,
    name               VARCHAR(80)   NOT NULL,
    -- The normalized brief (lib/stocks/basket.js normalizeBrief)
    brief_json         JSON          NOT NULL,
    -- { weights: [{ address, bps }], cashBps, forcedCashBps }
    targets_json       JSON          NOT NULL,
    -- The research behind the targets: summary, picks with reasons and sources, facts,
    -- assumptions, opinions, sentiment, and what the brief asked for that couldn't be met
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Stock Baskets: a theme brief, its researched targets and rebalance state'`,

  `CREATE TABLE IF NOT EXISTS stock_basket_trades (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Stock Baskets: every confirmed swap made through a basket'`,

  // Trades made from a stock's own page (baskets book theirs in stock_basket_trades). Written only
  // after the receipt is read onchain (lib/stocks/trades.js): the wallet sent it and the stock moved.
  `CREATE TABLE IF NOT EXISTS stock_trades (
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
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Stocks: trades made from a stock page, verified onchain'`,

  // The stocks a wallet starred, by underlying ticker (NVDA, not NVDAc), so one star covers both
  // issuers' tokens of the same company. Starred stocks list first on /stocks.
  `CREATE TABLE IF NOT EXISTS stock_stars (
    owner       CHAR(42)      NOT NULL,
    ticker      VARCHAR(12)   NOT NULL,
    created_at  TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (owner, ticker)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Stocks: the tickers each wallet starred'`,
]

let ready = null

/** Creates the basket tables once per server process. */
export function ensureBasketTables() {
  if (!ready) {
    ready = (async () => {
      for (const sql of BASKET_TABLES) await pool.query(sql)
    })().catch((error) => {
      ready = null
      throw error
    })
  }
  return ready
}

/** Hup's pool, but every query first waits for the basket tables. */
export const basketDb = {
  query: async (...args) => {
    await ensureBasketTables()
    return pool.query(...args)
  },
}
