-- Hup Games: mini game runs and leaderboards (lib/games/scores.js creates these on first use too).

CREATE TABLE IF NOT EXISTS game_runs (
  id CHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  game VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  started_ms BIGINT UNSIGNED NOT NULL,
  finished_ms BIGINT UNSIGNED NULL,
  score INT UNSIGNED NULL,
  address VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NULL,
  PRIMARY KEY (id),
  KEY idx_game_runs_started (started_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS game_scores (
  game VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  address VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  best INT UNSIGNED NOT NULL,
  plays INT UNSIGNED NOT NULL DEFAULT 1,
  best_ms BIGINT UNSIGNED NOT NULL,
  updated_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (game, address),
  KEY idx_game_scores_board (game, best, best_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
