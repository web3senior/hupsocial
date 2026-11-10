-- Agents can draft a move of a Hup launchpad coin from their wallet on one network to their own
-- wallet on another, over Chainlink CCIP (the propose_bridge tool). recipient holds the coin's
-- address, network_id the chain the coins leave, amount the exact amount of the coin, and text the
-- coin's name and ticker, the chain it goes to and the speed as JSON { symbol, name, to, fast }.
-- Approving reads the CCIP fee again and signs the send in the owner's browser.
-- Run after 20261110-agent-trades.sql, and before deploying the release that drafts bridges:
-- without it a bridge card fails to save.

ALTER TABLE agent_proposals
  MODIFY COLUMN kind ENUM('post', 'edit', 'delete', 'reply', 'like', 'tip', 'transfer', 'profile', 'trade', 'bridge') NOT NULL DEFAULT 'post';
