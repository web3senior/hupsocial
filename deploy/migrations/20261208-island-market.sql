-- Hup Island real estate: owners sell islands to each other (lib/islandMarket.js). Prices are in
-- LYX, paid on LUKSO through the HupIslandMarket contract, which pays the seller and Hup's fee in
-- one transaction; islands change hands furnished (layout, name and sound go with them).

-- Islands for sale at a fixed price: one listing per island, set and changed by its owner's signature
CREATE TABLE IF NOT EXISTS island_listings (
  plot_id SMALLINT UNSIGNED NOT NULL,
  seller_address VARCHAR(42) NOT NULL,
  price_wei VARCHAR(78) NOT NULL COMMENT 'LYX, in wei',
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  updated_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (plot_id),
  KEY idx_seller (seller_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: islands listed for sale';

-- Offers on owned islands, listed or not: a promise to pay, no coins held. Accepted, the buyer has
-- a day to pay (island_trades); one open offer per buyer per island
CREATE TABLE IF NOT EXISTS island_offers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  plot_id SMALLINT UNSIGNED NOT NULL,
  buyer_address VARCHAR(42) NOT NULL,
  seller_address VARCHAR(42) NOT NULL COMMENT 'who owned the island when the offer was made',
  price_wei VARCHAR(78) NOT NULL COMMENT 'LYX, in wei',
  status ENUM('open', 'accepted', 'done', 'declined', 'withdrawn', 'closed') NOT NULL DEFAULT 'open',
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  updated_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (id),
  KEY idx_plot_status (plot_id, status),
  KEY idx_buyer (buyer_address),
  KEY idx_seller (seller_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: offers on islands';

-- One purchase in progress: quoted when a buyer goes to pay for a listing (held 15 minutes) or
-- when an owner accepts an offer (held a day), paid through the market contract, then confirmed.
-- While one is open and unpaid, its island can't be repriced, delisted, gifted or sold to anyone else
CREATE TABLE IF NOT EXISTS island_trades (
  id CHAR(64) NOT NULL COMMENT 'the order id the contract records, hex without 0x',
  plot_id SMALLINT UNSIGNED NOT NULL,
  seller_address VARCHAR(42) NOT NULL,
  buyer_address VARCHAR(42) NOT NULL,
  price_wei VARCHAR(78) NOT NULL,
  offer_id BIGINT UNSIGNED NULL COMMENT 'the accepted offer it pays, NULL for a listing',
  market_address VARCHAR(42) NOT NULL COMMENT 'the contract it pays through',
  network_id INT UNSIGNED NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  expires_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  tx_hash VARCHAR(66) NULL,
  paid_at BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_tx_hash (tx_hash),
  KEY idx_plot_open (plot_id, tx_hash, expires_at),
  KEY idx_buyer (buyer_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: island purchases between players';

-- Every time an island changed hands between players: sold (with its price and transfer) or gifted
CREATE TABLE IF NOT EXISTS island_plot_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  plot_id SMALLINT UNSIGNED NOT NULL,
  from_address VARCHAR(42) NOT NULL,
  to_address VARCHAR(42) NOT NULL,
  kind ENUM('sale', 'gift') NOT NULL,
  price_wei VARCHAR(78) NULL,
  tx_hash VARCHAR(66) NULL,
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (id),
  KEY idx_plot (plot_id),
  KEY idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: islands sold and gifted';

-- Island settings the admin sets (the market contract's address, for one)
CREATE TABLE IF NOT EXISTS island_settings (
  name VARCHAR(64) NOT NULL,
  value VARCHAR(255) NOT NULL,
  updated_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: settings from the admin';

-- Every signed market action that went through: the exact message the wallet signed and its
-- signature, so a listing, offer, acceptance or gift can be proven later to have come from that wallet
CREATE TABLE IF NOT EXISTS island_market_signatures (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  action ENUM('list', 'delist', 'gift', 'accept', 'decline', 'offer', 'withdraw') NOT NULL,
  wallet_address VARCHAR(42) NOT NULL,
  plot_id SMALLINT UNSIGNED NULL,
  offer_id BIGINT UNSIGNED NULL,
  message TEXT NOT NULL,
  signature TEXT NOT NULL COMMENT 'hex; a Universal Profile signature can be longer than 65 bytes',
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (id),
  KEY idx_wallet (wallet_address, created_at),
  KEY idx_plot (plot_id, created_at),
  KEY idx_offer (offer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: signed real estate actions';
