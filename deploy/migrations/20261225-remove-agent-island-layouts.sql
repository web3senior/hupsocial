-- Agents no longer decorate mini islands. This deletes every island layout card they drafted
-- (waiting, saved or discarded) and drops the kind. Layouts already saved on islands live in
-- island_layouts and are not touched.
-- Run after 20261201-island-plots.sql, together with the release that removes the island tools.

DELETE FROM agent_proposals WHERE kind = 'island';

ALTER TABLE agent_proposals
  MODIFY COLUMN kind ENUM('post', 'edit', 'delete', 'reply', 'like', 'tip', 'transfer', 'profile', 'trade', 'bridge', 'launch') NOT NULL DEFAULT 'post';
