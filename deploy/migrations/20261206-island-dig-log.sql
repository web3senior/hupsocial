-- Hup Island: the dig log. One row for every finished dig (public and private spots, hidden chests and
-- the jackpot chest), kept for good: island_dug only marks which spots are dug and loses its rows when
-- an admin resets a round. The admin's dig log and each player's History tab read it.

CREATE TABLE IF NOT EXISTS island_dig_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  wallet_address VARCHAR(42) NOT NULL,
  dig_day CHAR(10) NOT NULL COMMENT '12-hour dig period, YYYYMMDD-n',
  spot SMALLINT UNSIGNED NOT NULL,
  kind VARCHAR(8) NOT NULL COMMENT 'public, private, chest or jackpot',
  paid_with VARCHAR(6) NULL COMMENT 'free or bought; NULL for chests, the jackpot and rows from before the log',
  shovel_level TINYINT UNSIGNED NULL,
  coins INT UNSIGNED NULL,
  finds VARCHAR(160) NOT NULL DEFAULT '' COMMENT 'find ids, comma separated',
  golden_piece VARCHAR(16) NULL,
  points INT UNSIGNED NULL,
  started_ms BIGINT UNSIGNED NULL,
  dug_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (id),
  KEY idx_wallet (wallet_address, id),
  KEY idx_dug_at (dug_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: every finished dig, for the admin and each player''s history';

-- The digs from before the log, as island_dug still holds them (only once: skipped when the log has rows)
INSERT INTO island_dig_log (wallet_address, dig_day, spot, kind, finds, dug_at)
SELECT d.wallet_address, d.dig_day, d.spot, IF(d.spot >= 1000, 'private', 'public'), IF(d.find_id = 'coins', '', d.find_id), d.dug_at
FROM island_dug d
WHERE NOT EXISTS (SELECT 1 FROM island_dig_log)
ORDER BY d.dug_at, d.dig_day, d.spot;
