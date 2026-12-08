-- Hup Island seasons and holidays (lib/islandThemes.js): how the island looks between two dates,
-- built by the admin from config/islandThemes.js's building blocks (weather, snow on the ground,
-- a tint over the light, set pieces such as the Christmas tree). Nothing about one is in code, so
-- a new season or holiday is a new row. While two overlap, the one that started last shows.

CREATE TABLE IF NOT EXISTS island_themes (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(64) NOT NULL,
  preset VARCHAR(32) NOT NULL DEFAULT '' COMMENT 'the preset it started from, for the admin list',
  config TEXT NOT NULL COMMENT 'JSON, config/islandThemes.js normalizeThemeConfig',
  starts_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  ends_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  created_at BIGINT UNSIGNED NOT NULL,
  updated_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  KEY idx_window (starts_at, ends_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: seasons and holidays';
