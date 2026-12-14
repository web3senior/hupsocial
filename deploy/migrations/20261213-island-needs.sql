-- Hup Island's food and water (config/islandNeeds.js): two meters per digger, full to start, used
-- up by digging and refilled at the waterfall, from palms and at Trader Pete's. `snack_day` is the
-- dig period the free coconuts were counted in, `coconuts_used` how many were shaken down in it.

ALTER TABLE island_diggers
  ADD COLUMN food TINYINT UNSIGNED NOT NULL DEFAULT 100 COMMENT 'config/islandNeeds.js, 0-100',
  ADD COLUMN water TINYINT UNSIGNED NOT NULL DEFAULT 100 COMMENT 'config/islandNeeds.js, 0-100',
  ADD COLUMN snack_day CHAR(10) NULL DEFAULT NULL COMMENT 'digDay the coconuts were counted in',
  ADD COLUMN coconuts_used TINYINT UNSIGNED NOT NULL DEFAULT 0;
