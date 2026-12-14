-- Hup Island's wardrobe: outfits and accessories (config/islandWardrobe.js) each wallet owns, paid
-- like the islands (island_orders kind 'wear'). The presence server takes off anything a walker
-- doesn't own here before anyone else sees it.

CREATE TABLE IF NOT EXISTS island_wardrobe (
  wallet_address VARCHAR(42) NOT NULL,
  item_id VARCHAR(16) NOT NULL COMMENT 'config/islandWardrobe.js id',
  order_id CHAR(32) NULL COMMENT 'the island_orders row that paid for it',
  acquired_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (wallet_address, item_id),
  KEY idx_item (item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: wardrobe items each wallet owns';

ALTER TABLE island_orders MODIFY COLUMN kind ENUM('plot', 'shovels', 'upgrade', 'treats', 'ad', 'wear') NOT NULL;

-- A look now carries a key per wardrobe slot too (islanderFigure's STYLE_MAX)
ALTER TABLE island_looks MODIFY COLUMN style VARCHAR(255) NULL DEFAULT NULL COMMENT 'islanderFigure style text; NULL until chosen, empty once reset';
