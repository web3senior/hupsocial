-- Hup Island fishing (src/lib/islandFish.js, config/islandFish.js): casting at the pier, the
-- waterfall pool, the swamp or out at sea in a rowboat; the server picks the fish and when it bites,
-- and times the reel. Free casts every dig period, bait packs sold like dig packs, rods from
-- Trader Pete. Catches go in a creel (sold for coins, grilled for food), fill the album, score
-- treasure points and decide fishing seasons: the longest single fish wins. Times are unix seconds
-- unless named _ms.

-- One row per angler: their rod, bait (bought casts), this dig period's free casts used, and the
-- cast in progress (its spot, when it went out, when the fish bites and for how long, and the fish
-- the server picked for it, kept here until it's reeled in or lost).
CREATE TABLE IF NOT EXISTS island_anglers (
  wallet_address VARCHAR(42) NOT NULL,
  rod_level TINYINT UNSIGNED NOT NULL DEFAULT 0,
  bait INT UNSIGNED NOT NULL DEFAULT 0,
  free_day CHAR(10) NOT NULL DEFAULT '' COMMENT 'digDay the free casts were counted in',
  free_used TINYINT UNSIGNED NOT NULL DEFAULT 0,
  cast_spot VARCHAR(8) NULL,
  cast_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  bite_ms INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'after cast_ms',
  window_ms INT UNSIGNED NOT NULL DEFAULT 0,
  fish_id VARCHAR(16) NULL,
  fish_cm DECIMAL(6, 1) NULL,
  cast_paid VARCHAR(6) NULL COMMENT 'free or bait',
  PRIMARY KEY (wallet_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: anglers, their rods, bait and the cast in progress';

-- The daily cast cap counter, per UTC calendar day.
CREATE TABLE IF NOT EXISTS island_cast_counts (
  cast_date CHAR(8) NOT NULL COMMENT 'UTC calendar day, YYYYMMDD',
  wallet_address VARCHAR(42) NOT NULL,
  casts INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (cast_date, wallet_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: casts each wallet made per UTC day, for the daily cap';

-- Fish each angler holds, by kind, until sold or grilled.
CREATE TABLE IF NOT EXISTS island_creel (
  wallet_address VARCHAR(42) NOT NULL,
  fish_id VARCHAR(16) NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (wallet_address, fish_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: fish held, by kind';

-- Every fish caught, kept for good: the album, the biggest catch board and fishing seasons read it.
CREATE TABLE IF NOT EXISTS island_catches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  wallet_address VARCHAR(42) NOT NULL,
  fish_id VARCHAR(16) NOT NULL,
  cm DECIMAL(6, 1) NOT NULL,
  spot VARCHAR(8) NOT NULL COMMENT 'pier, pool, swamp or sea',
  rod_level TINYINT UNSIGNED NOT NULL,
  paid_with VARCHAR(6) NOT NULL COMMENT 'free or bait',
  points INT UNSIGNED NOT NULL DEFAULT 0,
  caught_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY idx_wallet (wallet_address, id),
  KEY idx_caught (caught_at),
  KEY idx_cm (cm)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: every fish caught';

-- Seasons have a kind: the golden-pieces jackpot, or fishing (the longest single fish caught while it
-- runs wins, settled when it ends; won_catch_id is that catch).
ALTER TABLE island_seasons
  ADD COLUMN kind VARCHAR(8) NOT NULL DEFAULT 'jackpot' COMMENT 'jackpot or fishing' AFTER name,
  ADD COLUMN won_catch_id BIGINT UNSIGNED NULL AFTER won_dig_started_ms;

-- Bait packs are an order kind of their own; items holds the pack id.
ALTER TABLE island_orders MODIFY COLUMN kind ENUM('plot', 'shovels', 'upgrade', 'treats', 'ad', 'wear', 'drink', 'pet', 'petfood', 'bait') NOT NULL;
