-- Apps are listed, edited and reviewed in Hup's own database now. The HupApps contracts stay
-- deployed and their source stays in the repo, but nothing reads them.
--
-- Step 1 of 2, and it only adds: run it before switching to the release with the new apps page.
-- The release before that one keeps working on it too. Step 2 drops the contract's data.

-- Posts made before this embed an app by its chain and contract id; legacy_ref keeps them opening.
ALTER TABLE apps
  ADD COLUMN IF NOT EXISTS legacy_ref VARCHAR(32) DEFAULT NULL COMMENT '"<network id>:<HupApps id>", for posts that embed the app that way',
  ADD COLUMN IF NOT EXISTS updated_at BIGINT UNSIGNED DEFAULT NULL COMMENT 'Unix seconds of the last edit by its owner',
  ADD UNIQUE KEY IF NOT EXISTS uniq_legacy_ref (legacy_ref);

UPDATE apps SET legacy_ref = CONCAT(network_id, ':', app_id) WHERE app_id IS NOT NULL AND legacy_ref IS NULL;

-- One link per app from here on: the one that was reviewed to run inside posts.
UPDATE apps SET url = frame_url WHERE frame_url IS NOT NULL AND NOT (url <=> frame_url);

-- Most listed apps are games, and there was nothing to file them under.
INSERT INTO apps_category (name) SELECT 'Games' WHERE NOT EXISTS (SELECT 1 FROM apps_category WHERE name = 'Games');
INSERT INTO apps_category (name) SELECT 'Social' WHERE NOT EXISTS (SELECT 1 FROM apps_category WHERE name = 'Social');

-- The one wallet besides the admin that held MODERATOR_ROLE on a HupApps contract (LUKSO) keeps
-- reviewing apps. Admin → Apps adds and removes reviewers from here on.
INSERT IGNORE INTO user_roles (wallet_address, role, granted_by, note)
VALUES ('0xe11999ecae4c2cd5e719577f71fae32d5f6bc4d0', 'app_moderator', '0x20e229667cec8a0e9d3c6fb89693b2a44ec2c50e', 'Moderated apps on the LUKSO HupApps contract');

-- An app's owner can buy a spot in the Featured row for a set time, paid in any Hup mainnet's own
-- coin and checked onchain (src/lib/appFeatures.js). apps.featured stays a reviewer's own pick,
-- which costs nothing and has no end. Payments go to APPS_TREASURY_ADDRESS, or to
-- DECORATIONS_TREASURY_ADDRESS when that is not set; with neither, spots are simply not on sale.
ALTER TABLE apps
  ADD COLUMN IF NOT EXISTS featured_until BIGINT UNSIGNED DEFAULT NULL COMMENT 'Unix seconds a paid spot in the Featured row ends';

CREATE TABLE IF NOT EXISTS app_feature_orders (
  id CHAR(32) NOT NULL,
  app_id INT(11) NOT NULL,
  buyer CHAR(42) NOT NULL,
  pay_to CHAR(42) NOT NULL,
  network_id INT UNSIGNED NOT NULL,
  amount_wei VARCHAR(80) NOT NULL,
  price_usd DECIMAL(10,2) NOT NULL,
  coin_usd_price DOUBLE NOT NULL,
  days SMALLINT UNSIGNED NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  expires_at BIGINT UNSIGNED NOT NULL,
  tx_hash CHAR(66) DEFAULT NULL,
  paid_at BIGINT UNSIGNED DEFAULT NULL,
  featured_until BIGINT UNSIGNED DEFAULT NULL COMMENT 'When the spot ended after this payment',
  PRIMARY KEY (id),
  UNIQUE KEY uniq_feature_tx (network_id, tx_hash),
  KEY idx_feature_paid (paid_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Paid spots in the Featured row of Apps';
