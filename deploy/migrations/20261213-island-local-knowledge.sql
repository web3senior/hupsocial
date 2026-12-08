-- Hup Island: what the island's regulars (Mara, Kai, Juno) know, written by the admin, like Coco's
-- knowledge (island_dog_bowl.knowledge). The presence server (server/islandLocals.mjs) rereads it
-- every half minute and adds it to their AI prompt.

-- One row per key: 'all' for what every regular knows, else a regular's short id (mara, kai, juno)
CREATE TABLE IF NOT EXISTS island_local_knowledge (
  local_id VARCHAR(16) NOT NULL COMMENT 'all, or which regular: mara, kai, juno',
  knowledge TEXT NULL COMMENT 'facts, one per line, at most 2000 characters',
  updated_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (local_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: what the island''s regulars know, from the admin';
