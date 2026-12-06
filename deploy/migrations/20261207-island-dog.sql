-- Hup Island: Coco the island dog. His brain runs in the presence server (server/islandDog.mjs);
-- these tables are what he remembers between visits and restarts.

-- Each signed-in islander he knows: how fond of them he is, what they've done together, and a few
-- short things he remembers about them (from talking). Guests are remembered for their visit only.
CREATE TABLE IF NOT EXISTS island_dog_friends (
  wallet_address VARCHAR(42) NOT NULL,
  name VARCHAR(24) NOT NULL DEFAULT '' COMMENT 'what they asked him to call them',
  affection TINYINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '0-100',
  pets INT UNSIGNED NOT NULL DEFAULT 0,
  treats INT UNSIGNED NOT NULL DEFAULT 0,
  fetches INT UNSIGNED NOT NULL DEFAULT 0,
  talks INT UNSIGNED NOT NULL DEFAULT 0,
  memory VARCHAR(600) NOT NULL DEFAULT '' COMMENT 'short notes, one per line, newest last',
  treats_day CHAR(8) NOT NULL DEFAULT '' COMMENT 'UTC day of treats_today, YYYYMMDD',
  treats_today TINYINT UNSIGNED NOT NULL DEFAULT 0,
  first_seen BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  last_seen BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (wallet_address),
  KEY idx_last_seen (last_seen)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: who Coco the dog knows, and how well';

-- His diary: a line or two he writes about each UTC day once it's over, from what happened in it.
CREATE TABLE IF NOT EXISTS island_dog_journal (
  day CHAR(8) NOT NULL COMMENT 'UTC day, YYYYMMDD',
  entry VARCHAR(400) NOT NULL,
  stats VARCHAR(400) NOT NULL DEFAULT '' COMMENT 'the day''s counts, JSON',
  written_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: Coco the dog''s diary';
