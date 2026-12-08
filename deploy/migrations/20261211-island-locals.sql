-- Hup Island: the island's regulars (Mara the fisher, Kai the surfer, Juno the gardener). Their
-- brains run in the presence server (server/islandLocals.mjs); this table is what each of them
-- remembers about each signed-in islander between visits and restarts.

-- One row per islander per regular: what they asked to be called, how well the regular knows them,
-- how often they've chatted and a few short things the regular remembers about them (from talking).
CREATE TABLE IF NOT EXISTS island_local_friends (
  wallet_address VARCHAR(42) NOT NULL,
  local_id VARCHAR(16) NOT NULL COMMENT 'which regular: mara, kai, juno',
  name VARCHAR(24) NOT NULL DEFAULT '' COMMENT 'what they asked the regular to call them',
  affection TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0-100',
  talks INT UNSIGNED NOT NULL DEFAULT 0,
  memory VARCHAR(600) NOT NULL DEFAULT '' COMMENT 'short notes, one per line, newest last',
  first_seen BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  last_seen BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (wallet_address, local_id),
  KEY idx_last_seen (last_seen)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: who each of the island''s regulars knows, and how well';
