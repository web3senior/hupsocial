-- Hup Island ads: weekly slots on the ad billboard beside the market board on the arrival beach
-- (lib/islandAds.js). A buyer saves the ad (picture, title, link, the weeks it runs) as a draft,
-- pays it through the island shop like an island (kind 'ad'), and the admin reviews it before it
-- shows. A slot is one UTC week from Monday 00:00; the board shows one ad a week.

CREATE TABLE IF NOT EXISTS island_ads (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  buyer_address VARCHAR(42) NOT NULL,
  title VARCHAR(48) NOT NULL,
  image_url VARCHAR(255) NOT NULL COMMENT 'ipfs:// picture, drawn through /api/ipfs/file',
  link_url VARCHAR(200) NOT NULL DEFAULT '' COMMENT 'https:// link shown in the ad card; empty for none',
  weeks VARCHAR(200) NOT NULL COMMENT 'comma-joined Mondays (YYYY-MM-DD, UTC) it runs',
  status ENUM('draft', 'review', 'approved', 'rejected') NOT NULL DEFAULT 'draft',
  order_id CHAR(32) NULL COMMENT 'the island_orders row that paid it',
  price_usd DECIMAL(10, 2) NULL,
  note VARCHAR(255) NOT NULL DEFAULT '' COMMENT 'the admin''s reason when rejected',
  refund_tx VARCHAR(66) NULL COMMENT 'the admin''s refund transfer for a rejected paid ad',
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  paid_at BIGINT UNSIGNED NULL,
  reviewed_at BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY idx_buyer (buyer_address, created_at),
  KEY idx_status (status, paid_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: ads on the beach billboard';

-- Which paid ad holds each week: the primary key keeps two ads off the same week. Rows go when an
-- ad is rejected, so its weeks are free again.
CREATE TABLE IF NOT EXISTS island_ad_weeks (
  week DATE NOT NULL COMMENT 'the slot''s Monday, UTC',
  ad_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (week),
  KEY idx_ad (ad_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: booked ad weeks';

ALTER TABLE island_orders MODIFY COLUMN kind ENUM('plot', 'shovels', 'upgrade', 'treats', 'ad') NOT NULL;
