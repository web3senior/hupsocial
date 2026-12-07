-- Hup Island: Coco's food bowl. Her AI chats cost a little each; the bowl holds the credit they're
-- paid from (lib/islandDogShop.js fills it, server/islandDog.mjs spends it). Anyone can fill it by
-- buying treat packs (island_orders kind 'treats').

-- One row: what's left, what's been spent, and on how many chats (for "enough for about N chats")
CREATE TABLE IF NOT EXISTS island_dog_bowl (
  id TINYINT UNSIGNED NOT NULL,
  credit_micro BIGINT NOT NULL DEFAULT 0 COMMENT 'USD millionths left',
  spent_micro BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'USD millionths spent on the model, ever',
  chats INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'model calls paid from it, ever',
  payee_address VARCHAR(42) NULL COMMENT 'where treat pack payments go (set in admin); NULL means the island treasury',
  knowledge TEXT NULL COMMENT 'what she knows, written in the admin; added to her AI prompt',
  updated_at BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'unix seconds',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: Coco the dog''s AI credit';

-- A starter bowl of $2, so she can talk from day one
INSERT IGNORE INTO island_dog_bowl (id, credit_micro, updated_at) VALUES (1, 2000000, UNIX_TIMESTAMP());

-- Every feeding: a treat pack bought, once per transfer (the "Fed by" boards)
CREATE TABLE IF NOT EXISTS island_dog_feeds (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  wallet_address VARCHAR(42) NOT NULL,
  kind ENUM('pack') NOT NULL,
  usd DECIMAL(12, 4) NOT NULL COMMENT 'what it put in her bowl',
  treats SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'treats it gave the buyer',
  network_id INT UNSIGNED NOT NULL,
  tx_hash CHAR(66) NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (id),
  UNIQUE KEY uniq_tx (tx_hash),
  KEY idx_created (created_at),
  KEY idx_wallet (wallet_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: who fed Coco, and how much';

-- Treats someone bought, given after their free ones for the day
ALTER TABLE island_dog_friends ADD COLUMN bonus_treats SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'treats bought, used after the daily ones';

-- Treat packs sell through the island shop's orders
ALTER TABLE island_orders MODIFY COLUMN kind ENUM('plot', 'shovels', 'upgrade', 'treats') NOT NULL;

-- The address each order was quoted to pay, so confirming checks the same one even if the admin
-- changes where treat packs pay in between (NULL on older orders: the island treasury)
ALTER TABLE island_orders ADD COLUMN pay_to VARCHAR(42) NULL AFTER network_id;
