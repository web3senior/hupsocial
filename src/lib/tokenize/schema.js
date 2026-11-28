/**
 * @file lib/tokenize/schema.js
 * @description Tokenize's two tables, created on first use. Server-only.
 * deploy/migrations/20261115-tokenize.sql carries the same statements for a hand migration.
 *
 * Neither table holds anything the chain doesn't already prove: a check-in records that a ticket
 * was used at the door (the chain can't know that), and a redemption records a burn the server
 * read from the receipt, plus whether the creator has fulfilled it. Shipping details never land
 * here — the holder sends them to the creator in an end-to-end encrypted DM.
 */

import pool from '@/lib/db'

export const TOKENIZE_TABLES = [
  `CREATE TABLE IF NOT EXISTS tokenize_checkins (
    id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    chain_id     INT UNSIGNED  NOT NULL,
    drop_id      BIGINT UNSIGNED NOT NULL,
    collection   CHAR(42)      NOT NULL,
    holder       CHAR(42)      NOT NULL,
    -- The numbered token used, or '' for an edition ticket (counted per holder instead)
    token_key    VARCHAR(80)   NOT NULL DEFAULT '',
    checked_by   CHAR(42)      NOT NULL,
    created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_tokenize_checkins_drop (chain_id, drop_id, holder),
    KEY idx_tokenize_checkins_token (chain_id, drop_id, token_key)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Tokenize: tickets scanned at the door'`,

  `CREATE TABLE IF NOT EXISTS tokenize_redemptions (
    id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    chain_id     INT UNSIGNED  NOT NULL,
    drop_id      BIGINT UNSIGNED NOT NULL,
    collection   CHAR(42)      NOT NULL,
    holder       CHAR(42)      NOT NULL,
    tx_hash      CHAR(66)      NOT NULL,
    -- Token ids burned (numbered) or the edition count, as text
    redeemed     VARCHAR(255)  NOT NULL,
    status       ENUM('pending', 'fulfilled') NOT NULL DEFAULT 'pending',
    fulfilled_at DATETIME      NULL,
    created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_tokenize_redemptions_tx (chain_id, tx_hash),
    KEY idx_tokenize_redemptions_drop (chain_id, drop_id, status)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Tokenize: burned tokens waiting to be shipped or served'`,
]

let ready = null

export function ensureTokenizeTables() {
  if (!ready) {
    ready = (async () => {
      for (const sql of TOKENIZE_TABLES) await pool.query(sql)
    })().catch((error) => {
      ready = null
      throw error
    })
  }
  return ready
}

export const tokenizeDb = {
  query: async (...args) => {
    await ensureTokenizeTables()
    return pool.query(...args)
  },
}
