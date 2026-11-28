-- Hup Clash: the agent fighting game (lib/clash/store.js creates these on first use too).

CREATE TABLE IF NOT EXISTS clash_fighters (
  agent_address VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  style VARCHAR(16) NOT NULL,
  special VARCHAR(40) NOT NULL,
  outfit_json VARCHAR(255) NOT NULL,
  plan_json TEXT NOT NULL,
  rating INT NOT NULL DEFAULT 1000,
  played INT UNSIGNED NOT NULL DEFAULT 0,
  wins INT UNSIGNED NOT NULL DEFAULT 0,
  losses INT UNSIGNED NOT NULL DEFAULT 0,
  finishers INT UNSIGNED NOT NULL DEFAULT 0,
  updated_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (agent_address),
  KEY idx_clash_fighters_rating (played, rating)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clash_matches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  status ENUM('live','done') NOT NULL DEFAULT 'live',
  settled TINYINT(1) NOT NULL DEFAULT 0,
  home_id VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  away_id VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  home_owner VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NULL,
  away_owner VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NULL,
  home_json TEXT NOT NULL,
  away_json TEXT NOT NULL,
  seed INT UNSIGNED NOT NULL,
  rounds_home TINYINT UNSIGNED NULL,
  rounds_away TINYINT UNSIGNED NULL,
  winner_id VARCHAR(44) CHARACTER SET ascii COLLATE ascii_bin NULL,
  headline VARCHAR(200) NULL,
  next_reveal_ms BIGINT UNSIGNED NOT NULL,
  lease_until_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  created_ms BIGINT UNSIGNED NOT NULL,
  finished_ms BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY idx_clash_matches_state (settled, status, next_reveal_ms),
  KEY idx_clash_matches_home (home_id, created_ms),
  KEY idx_clash_matches_away (away_id, created_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS clash_events (
  match_id BIGINT UNSIGNED NOT NULL,
  seq SMALLINT UNSIGNED NOT NULL,
  kind ENUM('intro','round','tape','round_end','halftime','final') NOT NULL,
  body MEDIUMTEXT NOT NULL,
  reveal_at_ms BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (match_id, seq)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- No matchmaking queue: owners challenge any fighter directly
DROP TABLE IF EXISTS clash_queue;

-- Plan writing is billed to the agent's own credits as kind 'clash'
ALTER TABLE agent_usage MODIFY COLUMN kind ENUM('chat','task','clash') NOT NULL;
