-- Step 2 of 2: removes the HupApps contracts and everything that only came from them. The
-- listings themselves stay. Run once, after both of these are live:
--   1. the Hup release with the new apps page
--   2. the cidex build without its HupApps sync, restarted
-- The versions before those still read these columns.
-- Irreversible: this data can only come back by indexing the contracts again.

-- Anything cidex listed or moved between the two steps.
UPDATE apps SET legacy_ref = CONCAT(network_id, ':', app_id) WHERE app_id IS NOT NULL AND legacy_ref IS NULL;
UPDATE apps SET url = frame_url WHERE frame_url IS NOT NULL AND NOT (url <=> frame_url) AND updated_at IS NULL;

-- indexer_state points at contracts, so it goes first.
DELETE s FROM indexer_state s JOIN contracts c ON c.id = s.contract_id WHERE c.name = 'HupApps';
DELETE FROM contracts WHERE name = 'HupApps';

ALTER TABLE apps
  DROP INDEX IF EXISTS uniq_onchain_app,
  DROP INDEX IF EXISTS idx_directory,
  DROP INDEX IF EXISTS idx_embeddable,
  DROP INDEX IF EXISTS idx_owner,
  DROP COLUMN IF EXISTS source,
  DROP COLUMN IF EXISTS app_id,
  DROP COLUMN IF EXISTS onchain_category,
  DROP COLUMN IF EXISTS frame_url,
  DROP COLUMN IF EXISTS fee_paid,
  DROP COLUMN IF EXISTS metadata_cid,
  DROP COLUMN IF EXISTS metadata_fetched,
  DROP COLUMN IF EXISTS tx_hash,
  DROP COLUMN IF EXISTS log_index,
  DROP COLUMN IF EXISTS block_number,
  MODIFY COLUMN embeddable TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'Reviewed to run inside Hup; cleared when what was reviewed changes',
  ADD KEY IF NOT EXISTS idx_apps_owner (owner);
