/**
 * @file lib/launchpad/schema.js
 * @description The launchpad tables, created on first use as Hup's other features create theirs. Every
 * name carries `launchpad_`: Hup's database already has `launches`, `launch_trades` and
 * `launch_holders` from the old single-chain Hup Launch, which this does not touch.
 *
 * Financial rows are written only after lib/launchpad/verify.js has checked them against the chain.
 * Comment authors are Hup's own chat_users rows (INT UNSIGNED ids), so one wallet sign-in serves
 * the chat and coin comments alike. Server-only.
 */

import pool from '@/lib/db'
import { hasColumn } from '@/lib/schema'
import { tickerKey } from '@/lib/launchpad/protocol'

const TABLES = [
  // One row per coin. The token address is the same on every chain, so it is the key.
  `CREATE TABLE IF NOT EXISTS launchpad_launches (
    token             CHAR(42)      NOT NULL,
    name              VARCHAR(64)   NOT NULL,
    symbol            VARCHAR(16)   NOT NULL,
    creator           CHAR(42)      NOT NULL,
    factory           CHAR(42)      NOT NULL,
    cell              CHAR(42)      NOT NULL,
    ccip_pool         CHAR(42)      NOT NULL,
    -- The exact LaunchParams, so a chain still missing the coin can be launched with the same salt
    params_json       JSON          NOT NULL,
    opening_value_wei VARCHAR(40)   NOT NULL,
    description       VARCHAR(500)  NULL,
    image_url         VARCHAR(500)  NULL,
    created_at        TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (token),
    KEY idx_launchpad_launches_creator (creator),
    KEY idx_launchpad_launches_created (created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Tokenized stocks a coin can pair with, per chain, added by the admin (/admin/launchpad). A
  // disabled stock is offered to no new launch, but coins already paired with it keep resolving it.
  `CREATE TABLE IF NOT EXISTS launchpad_pairs (
    chain_key         VARCHAR(16)   NOT NULL,
    address           CHAR(42)      NOT NULL,
    symbol            VARCHAR(32)   NOT NULL,
    company           VARCHAR(64)   NOT NULL,
    decimals          TINYINT UNSIGNED NOT NULL,
    price_key         VARCHAR(128)  NOT NULL,
    enabled           TINYINT(1)    NOT NULL DEFAULT 1,
    -- Warning signs found when it was listed: pausable, blocklist, rebasing
    flags_json        JSON          NULL,
    created_at        TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (chain_key, address)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // One row per coin per chain: launched there or still waiting for that chain's signature.
  `CREATE TABLE IF NOT EXISTS launchpad_launch_chains (
    token             CHAR(42)      NOT NULL,
    chain_id          INT UNSIGNED  NOT NULL,
    chain_key         VARCHAR(16)   NOT NULL,
    share_bps         SMALLINT      UNSIGNED NOT NULL,
    local_supply      VARCHAR(40)   NOT NULL,
    status            ENUM('waiting', 'launched') NOT NULL DEFAULT 'waiting',
    position_token_id VARCHAR(80)   NULL,
    launched_at       TIMESTAMP     NULL,
    PRIMARY KEY (token, chain_id),
    CONSTRAINT fk_launchpad_launch_chains_token FOREIGN KEY (token) REFERENCES launchpad_launches (token) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Swaps decoded from Uniswap v4 PoolManager Swap events in a submitted transaction's receipt.
  `CREATE TABLE IF NOT EXISTS launchpad_trades (
    id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    token             CHAR(42)      NOT NULL,
    chain_id          INT UNSIGNED  NOT NULL,
    tx_hash           CHAR(66)      NOT NULL,
    log_index         INT UNSIGNED  NOT NULL,
    trader            CHAR(42)      NOT NULL,
    side              ENUM('buy', 'sell') NOT NULL,
    -- In ETH, a stock pair's converted at the trade's time (lib/launchpad/pairs.js)
    eth_wei           VARCHAR(40)   NOT NULL,
    token_wei         VARCHAR(48)   NOT NULL,
    price_wei         VARCHAR(48)   NOT NULL,
    -- A stock pair's amount in its own base units; NULL on an ETH pair, where eth_wei is it
    quote_amount      VARCHAR(48)   NULL,
    block_number      BIGINT UNSIGNED NOT NULL,
    traded_at         TIMESTAMP     NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_launchpad_trades_log (chain_id, tx_hash, log_index),
    KEY idx_launchpad_trades_token (token, traded_at),
    CONSTRAINT fk_launchpad_trades_token FOREIGN KEY (token) REFERENCES launchpad_launches (token) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // CCIP transfers sent from Hup. Delivery is tracked on ccip.chain.link by message id.
  `CREATE TABLE IF NOT EXISTS launchpad_transfers (
    id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    token             CHAR(42)      NOT NULL,
    source_chain_id   INT UNSIGNED  NOT NULL,
    dest_chain_id     INT UNSIGNED  NOT NULL,
    sender            CHAR(42)      NOT NULL,
    receiver          CHAR(42)      NOT NULL,
    amount_wei        VARCHAR(48)   NOT NULL,
    fee_wei           VARCHAR(40)   NOT NULL,
    tx_hash           CHAR(66)      NOT NULL,
    message_id        CHAR(66)      NULL,
    status            ENUM('sent', 'delivered', 'failed') NOT NULL DEFAULT 'sent',
    created_at        TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_launchpad_transfers_tx (source_chain_id, tx_hash),
    KEY idx_launchpad_transfers_sender (sender, created_at),
    CONSTRAINT fk_launchpad_transfers_token FOREIGN KEY (token) REFERENCES launchpad_launches (token) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Who holds each coin, per chain, replayed from the token's own Transfer events (lib/launchpad/holders.js).
  // Exact integers, since a balance is a uint256.
  `CREATE TABLE IF NOT EXISTS launchpad_holder_balances (
    token             CHAR(42)      NOT NULL,
    chain_id          INT UNSIGNED  NOT NULL,
    holder            CHAR(42)      NOT NULL,
    balance           DECIMAL(65,0) NOT NULL DEFAULT 0,
    PRIMARY KEY (token, chain_id, holder),
    KEY idx_launchpad_holders_balance (token, balance),
    CONSTRAINT fk_launchpad_holders_token FOREIGN KEY (token) REFERENCES launchpad_launches (token) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // How far each coin's Transfer events have been replayed on each chain: the next block to read.
  `CREATE TABLE IF NOT EXISTS launchpad_holder_sync (
    token             CHAR(42)      NOT NULL,
    chain_id          INT UNSIGNED  NOT NULL,
    next_block        BIGINT UNSIGNED NOT NULL,
    synced_at         TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (token, chain_id),
    CONSTRAINT fk_launchpad_holder_sync_token FOREIGN KEY (token) REFERENCES launchpad_launches (token) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Comments under each coin's page; a reply points at a top-level comment of the same coin.
  `CREATE TABLE IF NOT EXISTS launchpad_comments (
    id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    token             CHAR(42)      NOT NULL,
    author_id         INT UNSIGNED  NOT NULL,
    parent_id         BIGINT UNSIGNED NULL,
    body              TEXT          NOT NULL,
    created_at        DATETIME(3)   NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    deleted_at        DATETIME(3)   NULL,
    PRIMARY KEY (id),
    KEY idx_launchpad_comments_token (token, parent_id, id),
    KEY idx_launchpad_comments_author (author_id, created_at),
    CONSTRAINT fk_launchpad_comments_token FOREIGN KEY (token) REFERENCES launchpad_launches (token) ON DELETE CASCADE,
    CONSTRAINT fk_launchpad_comments_author FOREIGN KEY (author_id) REFERENCES chat_users (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // Following belongs to the authenticated account, never a browser or an unsigned address.
  `CREATE TABLE IF NOT EXISTS launchpad_follows (
    token CHAR(42) NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    active TINYINT(1) NOT NULL DEFAULT 1,
    updates_since DATETIME(3) NULL,
    milestones_since DATETIME(3) NULL,
    last_notified_at DATETIME(3) NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (token, user_id),
    KEY idx_launchpad_follows_user (user_id, active, created_at),
    CONSTRAINT fk_launchpad_follows_token FOREIGN KEY (token) REFERENCES launchpad_launches (token) ON DELETE CASCADE,
    CONSTRAINT fk_launchpad_follows_user FOREIGN KEY (user_id) REFERENCES chat_users (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS launchpad_updates (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    token CHAR(42) NOT NULL,
    author_id INT UNSIGNED NOT NULL,
    body TEXT NOT NULL,
    request_key CHAR(36) NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    deleted_at DATETIME(3) NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_launchpad_update_request (token, request_key),
    KEY idx_launchpad_updates_token (token, id),
    CONSTRAINT fk_launchpad_updates_token FOREIGN KEY (token) REFERENCES launchpad_launches (token) ON DELETE CASCADE,
    CONSTRAINT fk_launchpad_updates_author FOREIGN KEY (author_id) REFERENCES chat_users (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  // Durable outbox. The recipient cursor lets each worker invocation do bounded work.
  `CREATE TABLE IF NOT EXISTS launchpad_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    token CHAR(42) NOT NULL,
    event_key VARCHAR(80) NOT NULL,
    kind ENUM('update', 'milestone') NOT NULL,
    update_id BIGINT UNSIGNED NULL,
    title VARCHAR(191) NOT NULL,
    message TEXT NOT NULL,
    last_user_id INT UNSIGNED NOT NULL DEFAULT 0,
    completed TINYINT(1) NOT NULL DEFAULT 0,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (id),
    UNIQUE KEY uq_launchpad_event (token, event_key),
    KEY idx_launchpad_events_pending (completed, id),
    CONSTRAINT fk_launchpad_events_token FOREIGN KEY (token) REFERENCES launchpad_launches (token) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,

  `CREATE TABLE IF NOT EXISTS launchpad_notification_deliveries (
    event_id BIGINT UNSIGNED NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    notification_id BIGINT UNSIGNED NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (event_id, user_id),
    CONSTRAINT fk_launchpad_deliveries_event FOREIGN KEY (event_id) REFERENCES launchpad_events (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
]

// Columns added after a table first shipped: created above for a new database, added here to an
// existing one. Each entry is [table, column, definition].
const ADDED_COLUMNS = [
  ['launchpad_trades', 'quote_amount', 'VARCHAR(48) NULL AFTER price_wei'],
  ['launchpad_launches', 'milestone_checked_at', 'DATETIME(3) NULL'],
  // The ticker as compared (protocol.js tickerKey): one coin per ticker on Hup
  ['launchpad_launches', 'symbol_key', 'VARCHAR(64) NULL, ADD KEY idx_launchpad_launches_symbol_key (symbol_key)'],
]

// Rows stored before symbol_key existed get theirs, so older coins hold their tickers too
async function backfillTickerKeys() {
  for (const [table, key] of [
    ['launchpad_launches', 'token'],
  ]) {
    const [rows] = await pool.query(`SELECT ${key} AS id, symbol FROM ${table} WHERE symbol_key IS NULL`)
    for (const row of rows) await pool.query(`UPDATE ${table} SET symbol_key = ? WHERE ${key} = ?`, [tickerKey(row.symbol), row.id])
  }
}

let ready = null

/** Creates the coin tables once per server process, in order (later tables reference earlier ones). */
export function ensureLaunchpadTables() {
  if (!ready) {
    ready = (async () => {
      for (const sql of TABLES) await pool.query(sql)
      for (const [table, column, definition] of ADDED_COLUMNS) {
        if (!(await hasColumn(table, column))) {
          try {
            await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
          } catch (error) {
            // A web process and the alert worker can bootstrap the same column together.
            if (error.code !== 'ER_DUP_FIELDNAME') throw error
          }
        }
      }
      await backfillTickerKeys()
    })().catch((error) => {
      // A failed attempt must not stick: the next request tries again
      ready = null
      throw error
    })
  }
  return ready
}

/** Hup's pool, but every query first waits for the coin tables to exist. */
export const launchpadDb = {
  query: async (...args) => {
    await ensureLaunchpadTables()
    return pool.query(...args)
  },
  getConnection: async () => {
    await ensureLaunchpadTables()
    return pool.getConnection()
  },
}
