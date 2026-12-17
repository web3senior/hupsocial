-- Hup Island offers move into escrow: a buyer's offer now holds its LYX in the HupIslandOffers
-- contract on LUKSO until the owner accepts (and is paid at once), declines, the buyer withdraws
-- or it expires (lib/islandOffers.js). island_offers becomes a cache of that contract, keyed by its
-- own offer ids; offers from before, promises with nothing held, are closed.

ALTER TABLE island_offers
  ADD COLUMN chain_offer_id BIGINT UNSIGNED NULL COMMENT 'the offer id in HupIslandOffers; NULL for the old unescrowed offers' AFTER id,
  ADD COLUMN contract_address VARCHAR(42) NULL COMMENT 'the HupIslandOffers contract holding it' AFTER chain_offer_id,
  ADD COLUMN expires_at BIGINT UNSIGNED NULL COMMENT 'unix seconds; after it the buyer can only take it back' AFTER price_wei,
  ADD COLUMN fee_bps SMALLINT UNSIGNED NULL COMMENT 'Hup''s fee when the offer was made, basis points' AFTER expires_at,
  ADD UNIQUE KEY uniq_chain_offer (contract_address, chain_offer_id);

-- Unescrowed offers end here, and any accepted one's unpaid day to pay with them
UPDATE island_trades t JOIN island_offers o ON o.id = t.offer_id
  SET t.expires_at = UNIX_TIMESTAMP() - 1
  WHERE o.chain_offer_id IS NULL AND t.tx_hash IS NULL AND t.expires_at > UNIX_TIMESTAMP();
UPDATE island_offers SET status = 'closed', updated_at = UNIX_TIMESTAMP()
  WHERE chain_offer_id IS NULL AND status IN ('open', 'accepted');
