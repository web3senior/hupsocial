-- Agents can draft a buy or sell of a Hup launchpad coin from their own wallet (the propose_trade
-- tool). recipient holds the coin's address, network_id the chain, amount the exact amount in (the
-- network's coin for a buy, the launchpad coin for a sell), and text the side with the coin's name
-- and ticker as JSON { side, symbol, name }. Approving reads the price again and signs the swap in
-- the owner's browser.
-- Run after 20261102-agent-profile-drafts.sql, and before deploying the release that drafts trades:
-- without it a trade card fails to save.

ALTER TABLE agent_proposals
  MODIFY COLUMN kind ENUM('post', 'edit', 'delete', 'reply', 'like', 'tip', 'transfer', 'profile', 'trade') NOT NULL DEFAULT 'post';
