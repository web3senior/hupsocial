-- Hup Island: the daily dig cap counter. How many public and private spots each wallet dug on a UTC
-- calendar day, kept apart from island_dug (which marks which spots are dug), so an admin resetting
-- a round's spots never hands anyone extra digs past the cap.

CREATE TABLE IF NOT EXISTS island_dig_counts (
  dig_date CHAR(8) NOT NULL COMMENT 'UTC calendar day, YYYYMMDD',
  wallet_address VARCHAR(42) NOT NULL,
  digs INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (dig_date, wallet_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: public and private spots each wallet dug per UTC day, for the daily dig cap';
