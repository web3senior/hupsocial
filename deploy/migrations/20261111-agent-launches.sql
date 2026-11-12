-- Agents can draft the launch of a new Hup launchpad coin from their own wallet (the propose_launch
-- tool). recipient holds the address the coin will have, network_id the first chain it launches on,
-- and text the launch as JSON { params, description, feeRecipient, buys }: the factory's exact
-- params (frozen when drafted, so every chain is signed with the same ones), the coin's description,
-- where the creator's fee share goes (null for the agent's own wallet) and each chain's opening buy.
-- Approving signs the factory's launch on each chain in the owner's browser, with the agent's key.
-- Run after 20261110-agent-bridges.sql, and before deploying the release that drafts launches:
-- without it a launch card fails to save.

ALTER TABLE agent_proposals
  MODIFY COLUMN kind ENUM('post', 'edit', 'delete', 'reply', 'like', 'tip', 'transfer', 'profile', 'trade', 'bridge', 'launch') NOT NULL DEFAULT 'post';
