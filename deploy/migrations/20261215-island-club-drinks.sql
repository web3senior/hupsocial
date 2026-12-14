-- Hup Club bar: drinks and party treats (config/islandClubBar.js), paid like the Closet
-- (island_orders kind 'drink'). Each paid one gives its buyer a special dance until it runs out.
-- Run after 20261214-island-gifts.sql.

CREATE TABLE IF NOT EXISTS island_club_drinks (
  order_id CHAR(32) NOT NULL COMMENT 'the island_orders row that paid for it',
  wallet_address VARCHAR(42) NOT NULL,
  item_id VARCHAR(16) NOT NULL COMMENT 'config/islandClubBar.js id',
  starts_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  ends_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (order_id),
  KEY idx_wallet_ends (wallet_address, ends_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: drinks bought at the Hup Club bar';

ALTER TABLE island_orders MODIFY COLUMN kind ENUM('plot', 'shovels', 'upgrade', 'treats', 'ad', 'wear', 'drink') NOT NULL;
