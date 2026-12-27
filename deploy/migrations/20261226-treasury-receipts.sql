-- Every transfer that has paid for something in any of Hup's shops, so that none of them can pay for a
-- second thing in another one. New ones are written down by lib/onchainPayment.js. Safe to repeat, and to
-- run before or after the release that brings it. Needs 20261224-treasury-receipts.sql.
INSERT IGNORE INTO treasury_receipts (network_id, tx_hash, purpose)
  SELECT network_id, LOWER(tx_hash), 'patrons' FROM patron_contributions WHERE tx_hash IS NOT NULL AND CHAR_LENGTH(tx_hash) = 66;

INSERT IGNORE INTO treasury_receipts (network_id, tx_hash, purpose)
  SELECT network_id, LOWER(tx_hash), 'premium' FROM premium_orders WHERE tx_hash IS NOT NULL AND CHAR_LENGTH(tx_hash) = 66;

INSERT IGNORE INTO treasury_receipts (network_id, tx_hash, purpose)
  SELECT network_id, LOWER(tx_hash), 'decorations' FROM decoration_orders WHERE tx_hash IS NOT NULL AND CHAR_LENGTH(tx_hash) = 66;

INSERT IGNORE INTO treasury_receipts (network_id, tx_hash, purpose)
  SELECT network_id, LOWER(tx_hash), 'agents' FROM agent_topups WHERE tx_hash IS NOT NULL AND CHAR_LENGTH(tx_hash) = 66;

INSERT IGNORE INTO treasury_receipts (network_id, tx_hash, purpose)
  SELECT network_id, LOWER(tx_hash), 'island' FROM island_orders WHERE tx_hash IS NOT NULL AND CHAR_LENGTH(tx_hash) = 66;

INSERT IGNORE INTO treasury_receipts (network_id, tx_hash, purpose)
  SELECT network_id, LOWER(tx_hash), 'radio' FROM radio_orders WHERE tx_hash IS NOT NULL AND CHAR_LENGTH(tx_hash) = 66;

INSERT IGNORE INTO treasury_receipts (network_id, tx_hash, purpose)
  SELECT network_id, LOWER(tx_hash), 'apps' FROM app_feature_orders WHERE tx_hash IS NOT NULL AND CHAR_LENGTH(tx_hash) = 66;
