-- Hup Island treasure digging (src/lib/islandDig.js): sparkling dig spots appear on the island each
-- day (where comes from the date, config/islandDig.js), each can be dug once a day by whoever gets
-- there first, and what's found is rolled on the server. Everyone gets a few free digs a day (island
-- owners more, plus private spots on their islands); more digs come from packs, and better shovels
-- (faster, luckier) from the trading post or a purchase, all sold through island_orders like the
-- islands. A weekly leaderboard pays its top ten when the week turns. Times are unix seconds unless
-- named _ms.

-- One row per digger: coins, digs bought, today's free digs used, the shovel they own, the dig in
-- progress (started_ms; the server times every dig) and the hidden chest a treasure map led them to.
CREATE TABLE IF NOT EXISTS island_diggers (
  wallet_address VARCHAR(42) NOT NULL,
  coins INT UNSIGNED NOT NULL DEFAULT 0,
  shovels INT UNSIGNED NOT NULL DEFAULT 0,
  free_day CHAR(10) NOT NULL DEFAULT '',
  free_used TINYINT UNSIGNED NOT NULL DEFAULT 0,
  shovel_level TINYINT UNSIGNED NOT NULL DEFAULT 0,
  dig_spot SMALLINT UNSIGNED NULL,
  dig_started_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  chest_plot SMALLINT UNSIGNED NULL,
  PRIMARY KEY (wallet_address),
  KEY idx_level (shovel_level)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Spots dug, per day: a spot is one per day, so the primary key is the claim. Public spots are
-- 0..47; an owner's private spots are 1000 + island * 10 + n.
CREATE TABLE IF NOT EXISTS island_dug (
  dig_day CHAR(10) NOT NULL,
  spot SMALLINT UNSIGNED NOT NULL,
  wallet_address VARCHAR(42) NOT NULL,
  find_id VARCHAR(32) NOT NULL,
  dug_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (dig_day, spot),
  KEY idx_wallet (wallet_address, dug_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- What each digger holds that isn't coins: shells, gems, map pieces and legendary decor, by count.
CREATE TABLE IF NOT EXISTS island_finds (
  wallet_address VARCHAR(42) NOT NULL,
  find_id VARCHAR(32) NOT NULL,
  quantity INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (wallet_address, find_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Treasure points per ISO week (YYYY-Www, UTC): the weekly leaderboard.
CREATE TABLE IF NOT EXISTS island_points (
  week CHAR(8) NOT NULL,
  wallet_address VARCHAR(42) NOT NULL,
  points INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (week, wallet_address),
  KEY idx_week_points (week, points)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- A finished week: its prizes paid once (the primary key is the guard) and its champion, who
-- wears the crown on the island the week after.
CREATE TABLE IF NOT EXISTS island_weeks (
  week CHAR(8) NOT NULL,
  champion VARCHAR(42) NULL,
  settled_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (week)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Seasons: a LYX jackpot chest hidden on a mini island (chest_plot, kept secret), found by whoever
-- first collects all four golden jackpot pieces in the season and digs it. Any dig can turn up a
-- piece, at most one per player a day. The pot grows by pot_share of every dig pack and shovel sold
-- while the season runs (pot_added_lyx, valued in LYX when sold). The admin pays the winner from
-- their own wallet and records the transfer (paid_tx).
CREATE TABLE IF NOT EXISTS island_seasons (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(64) NOT NULL,
  jackpot_lyx DECIMAL(18, 4) NOT NULL,
  pot_share DECIMAL(5, 4) NOT NULL DEFAULT 0.2000,
  pot_added_lyx DECIMAL(18, 4) NOT NULL DEFAULT 0,
  starts_at BIGINT UNSIGNED NOT NULL,
  ends_at BIGINT UNSIGNED NOT NULL,
  chest_plot SMALLINT UNSIGNED NOT NULL,
  winner VARCHAR(42) NULL,
  won_at BIGINT UNSIGNED NULL,
  -- When the winning dig started (ms), for the record: the server timed it to the jackpot's 5 s
  won_dig_started_ms BIGINT UNSIGNED NULL,
  paid_tx VARCHAR(66) NULL,
  paid_at BIGINT UNSIGNED NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY idx_window (starts_at, ends_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- The golden jackpot pieces each digger has found in a season (one of each of the four), with the
-- dig that turned each up (its day and spot) and when: the record that proves who completed the map
-- and when.
CREATE TABLE IF NOT EXISTS island_season_pieces (
  season_id INT UNSIGNED NOT NULL,
  wallet_address VARCHAR(42) NOT NULL,
  piece VARCHAR(8) NOT NULL,
  found_at BIGINT UNSIGNED NOT NULL,
  dig_day CHAR(10) NULL,
  spot SMALLINT UNSIGNED NULL,
  -- Whether the dig that found it was a free daily one or a bought one
  source VARCHAR(8) NULL,
  PRIMARY KEY (season_id, wallet_address, piece)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Dig packs and shovel upgrades are order kinds of their own; items holds the pack or shovel id.
ALTER TABLE island_orders MODIFY COLUMN kind ENUM('plot', 'shovels', 'upgrade') NOT NULL;
