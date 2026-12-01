-- Hup Island, offchain for now (src/lib/islandShop.js): the mini islands are sold the way avatar
-- decorations are. A quote fixes one coin amount, the buyer pays it to the treasury in a single
-- plain transfer, and confirming the transfer onchain grants the order. Plot (island) numbers are
-- the ones config/islandPlots.js draws, so they can later become NFT token ids as they are. Times
-- are unix seconds; amount_wei is text since it outgrows BIGINT.

-- One order for one or more islands. items is the comma-joined island numbers.
CREATE TABLE IF NOT EXISTS island_orders (
  id CHAR(32) NOT NULL,
  kind ENUM('plot') NOT NULL,
  buyer_address VARCHAR(42) NOT NULL,
  items VARCHAR(512) NOT NULL,
  network_id INT UNSIGNED NOT NULL,
  amount_wei VARCHAR(78) NOT NULL,
  price_usd DECIMAL(10, 2) NOT NULL,
  coin_usd_price DECIMAL(24, 10) NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL,
  tx_hash VARCHAR(66) NULL,
  paid_at BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_tx_hash (tx_hash),
  KEY idx_buyer (buyer_address, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Who holds each plot. A plot with no row is for sale. name is the owner's sign over it.
CREATE TABLE IF NOT EXISTS island_plots (
  plot_id SMALLINT UNSIGNED NOT NULL,
  owner_address VARCHAR(42) NOT NULL,
  order_id CHAR(32) NULL,
  name VARCHAR(40) NOT NULL DEFAULT '',
  acquired_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (plot_id),
  KEY idx_owner (owner_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- What stands on each plot: a JSON array of { item, x, z, rotation, scale } in the plot's own
-- metres from its centre, saved by the owner's signature (or their agent's card, approved by them).
-- signed_at is the signed message's time: a newer layout replaces an older one, never the reverse.
CREATE TABLE IF NOT EXISTS island_layouts (
  plot_id SMALLINT UNSIGNED NOT NULL,
  objects TEXT NOT NULL,
  signed_at BIGINT UNSIGNED NOT NULL,
  updated_by VARCHAR(42) NOT NULL,
  -- The owner's own sound (an uploaded audio file, ipfs:// or https://), looped for visitors
  -- while they stand on the island; NULL for none
  sound_url VARCHAR(255) NULL,
  PRIMARY KEY (plot_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Agents can draft a plot layout for their owner (the propose_island_decor tool); approving the
-- card signs and saves it. text holds { plot, objects } as JSON.
ALTER TABLE agent_proposals
  MODIFY COLUMN kind ENUM('post', 'edit', 'delete', 'reply', 'like', 'tip', 'transfer', 'profile', 'trade', 'bridge', 'launch', 'island') NOT NULL DEFAULT 'post';
