-- Hup Island answering machine (server/islandMachine.mjs): messages and missed calls left for an
-- islander while they're away, kept to their latest 100, and the callers each islander blocked.
-- Run after 20261215-island-club-drinks.sql.

CREATE TABLE IF NOT EXISTS island_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  to_wallet VARCHAR(42) NOT NULL COMMENT 'whose machine it is on',
  from_wallet VARCHAR(42) NOT NULL COMMENT 'who called',
  text VARCHAR(140) NULL DEFAULT NULL COMMENT 'what they said; NULL for a missed call',
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  read_at BIGINT UNSIGNED NULL DEFAULT NULL COMMENT 'unix seconds; NULL while new',
  PRIMARY KEY (id),
  KEY idx_to (to_wallet, created_at),
  KEY idx_call (to_wallet, from_wallet, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: answering machine messages';

CREATE TABLE IF NOT EXISTS island_message_blocks (
  wallet VARCHAR(42) NOT NULL COMMENT 'whose machine',
  blocked_wallet VARCHAR(42) NOT NULL COMMENT 'the caller they blocked',
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (wallet, blocked_wallet)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: callers blocked from an answering machine';
