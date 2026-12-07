-- Hup Island real estate history: every deal an island has been through, priced so they can be
-- charted side by side. Adds each island's first sale (bought from Hup, kind 'first') to the
-- player-to-player sales and gifts already kept, and a USD value for each priced deal: a first
-- sale's is the price it was sold at, a resale's is its LYX price at that day's LYX/USD rate.

ALTER TABLE island_plot_history
  MODIFY COLUMN kind ENUM('first', 'sale', 'gift') NOT NULL,
  ADD COLUMN price_usd DECIMAL(12, 2) NULL COMMENT 'the deal in USD at the time; NULL for a gift' AFTER price_wei,
  ADD COLUMN network_id INT UNSIGNED NULL COMMENT 'where price_wei was paid: LUKSO for resales, the buyer''s network for a first sale' AFTER price_usd;

-- The first sales already made, from the shop's paid orders: at the first prices (Lagoon islands,
-- numbers 1 to 12, $25; Reef islands, 13 to 36, $15), each island's share of its order's coins, by
-- the wallet that bought it, when it was paid. "From" is the zero address: Hup itself.
INSERT INTO island_plot_history (plot_id, from_address, to_address, kind, price_wei, price_usd, network_id, tx_hash, created_at)
SELECT
  p.plot_id,
  '0x0000000000000000000000000000000000000000',
  o.buyer_address,
  'first',
  CAST(FLOOR(CAST(o.amount_wei AS DECIMAL(65, 0)) * (CASE WHEN p.plot_id <= 12 THEN 25 ELSE 15 END) / o.price_usd) AS CHAR),
  CASE WHEN p.plot_id <= 12 THEN 25 ELSE 15 END,
  o.network_id,
  o.tx_hash,
  o.paid_at
FROM island_plots p
JOIN island_orders o ON o.id = p.order_id AND o.kind = 'plot' AND o.paid_at IS NOT NULL AND o.price_usd > 0
WHERE NOT EXISTS (SELECT 1 FROM island_plot_history h WHERE h.plot_id = p.plot_id AND h.kind = 'first');
