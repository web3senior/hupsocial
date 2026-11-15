/**
 * @file lib/radio/schema.js
 * @description Hup Radio's tables, created on first use. Server-only.
 * deploy/migrations/20261115-radio.sql carries the same statements for a hand migration.
 *
 * Offchain v1: the frequency's owner and year live here, and only the coin payments are onchain.
 * Moving ownership to a token later replaces radio_stations.owner; the rest stays.
 */

import pool from '@/lib/db'

export const RADIO_TABLES = [
  `CREATE TABLE IF NOT EXISTS radio_stations (
    freq          SMALLINT UNSIGNED NOT NULL,
    owner         CHAR(42)      NOT NULL,
    name          VARCHAR(80)   NOT NULL DEFAULT '',
    description   VARCHAR(400)  NOT NULL DEFAULT '',
    -- Hosted image shown on the radio's screen when a track has no cover of its own
    logo_uri      VARCHAR(768)  NULL,
    expires_at    INT UNSIGNED  NOT NULL,
    -- The owner's switch, and Hup's: a takedown silences the stream without touching ownership
    on_air        TINYINT(1)    NOT NULL DEFAULT 1,
    taken_down    TINYINT(1)    NOT NULL DEFAULT 0,
    -- When the playlist started, in unix ms: every listener computes the same position from it
    epoch_ms      BIGINT UNSIGNED NOT NULL,
    acquired_at   INT UNSIGNED  NOT NULL,
    updated_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (freq),
    KEY idx_radio_stations_owner (owner)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Hup Radio: who holds each frequency, until when'`,

  `CREATE TABLE IF NOT EXISTS radio_orders (
    id             CHAR(32)      NOT NULL,
    buyer          CHAR(42)      NOT NULL,
    freq           SMALLINT UNSIGNED NOT NULL,
    network_id     INT UNSIGNED  NOT NULL,
    amount_wei     VARCHAR(80)   NOT NULL,
    price_usd      DECIMAL(12,2) NOT NULL,
    coin_usd_price DOUBLE        NOT NULL,
    created_at     INT UNSIGNED  NOT NULL,
    expires_at     INT UNSIGNED  NOT NULL,
    tx_hash        CHAR(66)      NULL,
    paid_at        INT UNSIGNED  NULL,
    -- 'refund' when the transfer arrived after someone else took the frequency
    status         ENUM('open', 'paid', 'refund') NOT NULL DEFAULT 'open',
    PRIMARY KEY (id),
    UNIQUE KEY uq_radio_orders_tx (network_id, tx_hash),
    KEY idx_radio_orders_freq (freq, status, expires_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Hup Radio: yearly frequency purchases and renewals'`,

  `CREATE TABLE IF NOT EXISTS radio_tracks (
    id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    freq         SMALLINT UNSIGNED NOT NULL,
    owner        CHAR(42)      NOT NULL,
    uri          VARCHAR(768)  NOT NULL,
    title        VARCHAR(160)  NOT NULL,
    cover_uri    VARCHAR(768)  NULL,
    duration_ms  INT UNSIGNED  NOT NULL,
    size_bytes   BIGINT UNSIGNED NOT NULL,
    position     INT UNSIGNED  NOT NULL DEFAULT 0,
    created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_radio_tracks_freq (freq, position)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Hup Radio: audio a station plays, in order'`,

  `CREATE TABLE IF NOT EXISTS radio_tips (
    id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    freq         SMALLINT UNSIGNED NOT NULL,
    recipient    CHAR(42)      NOT NULL,
    tipper       CHAR(42)      NOT NULL,
    network_id   INT UNSIGNED  NOT NULL,
    tx_hash      CHAR(66)      NOT NULL,
    amount_wei   VARCHAR(80)   NOT NULL,
    usd_value    DECIMAL(12,2) NULL,
    message      VARCHAR(280)  NOT NULL DEFAULT '',
    created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_radio_tips_tx (network_id, tx_hash),
    KEY idx_radio_tips_freq (freq, created_at)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Hup Radio: tips listeners sent to station owners'`,
]

// Columns added after the tables first shipped. CREATE TABLE above already has them; these bring
// an older table up to date. MySQL has no ADD COLUMN IF NOT EXISTS, so a duplicate is the "done" answer.
const RADIO_COLUMNS = [
  'ALTER TABLE radio_stations ADD COLUMN logo_uri VARCHAR(768) NULL AFTER description',
  'ALTER TABLE radio_tracks ADD COLUMN cover_uri VARCHAR(768) NULL AFTER title',
]

const DUPLICATE_COLUMN = 'ER_DUP_FIELDNAME'

let ready = null

export function ensureRadioTables() {
  if (!ready) {
    ready = (async () => {
      for (const sql of RADIO_TABLES) await pool.query(sql)
      for (const sql of RADIO_COLUMNS) {
        await pool.query(sql).catch((error) => {
          if (error?.code !== DUPLICATE_COLUMN) throw error
        })
      }
    })().catch((error) => {
      ready = null
      throw error
    })
  }
  return ready
}
