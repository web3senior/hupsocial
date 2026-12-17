-- Island levels (config/islandLevels.js): an island's level, kept by the island when it changes
-- hands, and the order kind that buys the next one. Apply after 20261217-island-fishing.sql (its
-- order kinds include 'bait').

ALTER TABLE island_plots ADD COLUMN level TINYINT UNSIGNED NOT NULL DEFAULT 1 COMMENT '1 to 5, config/islandLevels.js' AFTER name;

ALTER TABLE island_orders MODIFY COLUMN kind ENUM('plot', 'shovels', 'upgrade', 'treats', 'ad', 'wear', 'drink', 'pet', 'petfood', 'bait', 'level') NOT NULL;
