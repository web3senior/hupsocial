-- Hup Island: how each signed-in islander looks, so it follows their wallet to every device and
-- outlives presence-server restarts (server/islandPresence.mjs loads it on hello, saves each change).
-- Visitors without a wallet keep their look in their own browser only.
CREATE TABLE IF NOT EXISTS island_looks (
  wallet_address VARCHAR(42) NOT NULL,
  gender VARCHAR(4) NULL DEFAULT NULL COMMENT 'girl or boy; NULL until chosen',
  style VARCHAR(120) NULL DEFAULT NULL COMMENT 'islanderFigure style text; NULL until chosen, empty once reset',
  updated_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (wallet_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: each islander''s figure and look';
