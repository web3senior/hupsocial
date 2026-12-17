-- Hup Island events and TVs (src/lib/islandEvents.js, src/lib/islandTv.js, config/islandEvents.js,
-- config/islandTv.js). An island owner hosts events on their island (open, invite-only or held to
-- a token's holders) that anyone can say they're going to, and buys a TV for the island that plays
-- a YouTube playlist in step for everyone watching. Apply after 20261217-island-levels.sql (its
-- order kinds include 'level'). Times are unix seconds unless named _ms.

-- One row per island with a TV: what's on it and where playback stands. A TV belongs to the island,
-- not the wallet, so it stays when the island changes hands (like its level). `playlist` is a JSON
-- list of { id, title, seconds } (YouTube ids; seconds once a player has read the length).
-- Playing: video `idx` started at `started_ms`. Paused: `paused_at` seconds into video `idx`.
CREATE TABLE IF NOT EXISTS island_tvs (
  plot_id SMALLINT UNSIGNED NOT NULL,
  order_id CHAR(32) NULL,
  playlist JSON NOT NULL,
  idx SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  started_ms BIGINT UNSIGNED NOT NULL DEFAULT 0,
  paused_at INT UNSIGNED NULL COMMENT 'seconds into the video while paused, NULL while playing',
  switched_off TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'an admin turned it off',
  bought_at INT UNSIGNED NOT NULL,
  updated_at INT UNSIGNED NOT NULL,
  PRIMARY KEY (plot_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: island TVs and their playlists';

-- Visitors' reports of what a TV played, for the admin.
CREATE TABLE IF NOT EXISTS island_tv_reports (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  plot_id SMALLINT UNSIGNED NOT NULL,
  reporter_address VARCHAR(42) NOT NULL,
  video_id VARCHAR(16) NOT NULL,
  title VARCHAR(200) NULL,
  created_at INT UNSIGNED NOT NULL,
  resolved_at INT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY one_report (plot_id, reporter_address, video_id),
  KEY open_reports (resolved_at, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: reported TV videos';

-- Events an island's owner hosts on it. `access`: open (anyone), invite (the wallets in
-- island_event_invites) or token (holders of gate_token on gate_chain). `reminded_at` marks the
-- "starting soon" notifications as sent, so they go out once.
CREATE TABLE IF NOT EXISTS island_events (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  plot_id SMALLINT UNSIGNED NOT NULL,
  host_address VARCHAR(42) NOT NULL,
  kind VARCHAR(16) NOT NULL COMMENT 'config/islandEvents.js EVENT_KINDS',
  title VARCHAR(120) NOT NULL,
  about VARCHAR(600) NOT NULL DEFAULT '',
  starts_at INT UNSIGNED NOT NULL,
  ends_at INT UNSIGNED NOT NULL,
  access ENUM('open', 'invite', 'token') NOT NULL DEFAULT 'open',
  gate_chain INT UNSIGNED NULL,
  gate_token VARCHAR(42) NULL,
  gate_name VARCHAR(80) NULL,
  created_at INT UNSIGNED NOT NULL,
  cancelled_at INT UNSIGNED NULL,
  reminded_at INT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY by_end (cancelled_at, ends_at),
  KEY by_plot (plot_id, starts_at),
  KEY by_host (host_address, ends_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: events hosted on islands';

-- Who an invite-only event is for.
CREATE TABLE IF NOT EXISTS island_event_invites (
  event_id INT UNSIGNED NOT NULL,
  wallet_address VARCHAR(42) NOT NULL,
  PRIMARY KEY (event_id, wallet_address),
  KEY by_wallet (wallet_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: event invites';

-- Who said they're going.
CREATE TABLE IF NOT EXISTS island_event_rsvps (
  event_id INT UNSIGNED NOT NULL,
  wallet_address VARCHAR(42) NOT NULL,
  created_at INT UNSIGNED NOT NULL,
  PRIMARY KEY (event_id, wallet_address),
  KEY by_wallet (wallet_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: who is going to which event';

ALTER TABLE island_orders MODIFY COLUMN kind ENUM('plot', 'shovels', 'upgrade', 'treats', 'ad', 'wear', 'drink', 'pet', 'petfood', 'bait', 'level', 'tv') NOT NULL;
