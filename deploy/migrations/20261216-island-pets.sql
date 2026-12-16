-- Hup Island: pets from Penny's pet shop (config/islandPets.js). Bought like Closet items (island_orders
-- kind 'pet', or a gift for someone else) and fed by anyone (kind 'petfood'). Each pet's brain runs in
-- the presence server (server/islandPets.mjs); this row is the pet: who owns it, what it is, what its
-- owner set for it, what it remembers of its owner, and its food bowl (the credit its AI chats run on).
-- Run after 20261215-island-club-drinks.sql (which last widened island_orders.kind).

CREATE TABLE IF NOT EXISTS island_pets (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner_address VARCHAR(42) NOT NULL,
  species VARCHAR(12) NOT NULL DEFAULT 'dog',
  breed VARCHAR(24) NOT NULL COMMENT 'config/islandPets.js PET_BREEDS id',
  name VARCHAR(24) NOT NULL,
  sex ENUM('girl', 'boy') NOT NULL DEFAULT 'boy',
  profile_address VARCHAR(42) NULL COMMENT 'its own wallet or Universal Profile, set by its owner',
  home_plot SMALLINT UNSIGNED NULL COMMENT 'the owner''s mini island it lives on; NULL: it goes where its owner goes',
  out_with TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1: comes out with its owner when they visit',
  chat_all TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1: anyone may chat with it (from its bowl); 0: only its owner',
  owner_name VARCHAR(24) NOT NULL DEFAULT '' COMMENT 'what its owner asked to be called',
  affection TINYINT UNSIGNED NOT NULL DEFAULT 30 COMMENT 'how fond it is of its owner, 0-100',
  pets INT UNSIGNED NOT NULL DEFAULT 0,
  treats INT UNSIGNED NOT NULL DEFAULT 0,
  fetches INT UNSIGNED NOT NULL DEFAULT 0,
  talks INT UNSIGNED NOT NULL DEFAULT 0,
  memory VARCHAR(900) NOT NULL DEFAULT '' COMMENT 'short notes about its owner, one per line, newest last',
  credit_micro BIGINT NOT NULL DEFAULT 0 COMMENT 'USD millionths left in its bowl',
  spent_micro BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'USD millionths spent on the model, ever',
  chats INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'model calls paid from its bowl, ever',
  order_id CHAR(32) NULL,
  gifted_by VARCHAR(42) NULL COMMENT 'who bought it for its owner; NULL when they bought it themselves',
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  last_seen BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'unix seconds',
  PRIMARY KEY (id),
  UNIQUE KEY uniq_order (order_id),
  KEY idx_owner (owner_address),
  KEY idx_home (home_plot)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: pets people own';

-- Pets and their food sell through the island shop's orders
ALTER TABLE island_orders MODIFY COLUMN kind ENUM('plot', 'shovels', 'upgrade', 'treats', 'ad', 'wear', 'drink', 'pet', 'petfood') NOT NULL;

-- The name a pet order gives its pet
ALTER TABLE island_orders ADD COLUMN label VARCHAR(40) NULL DEFAULT NULL COMMENT 'pet orders: the name chosen for the pet' AFTER gift_note;
