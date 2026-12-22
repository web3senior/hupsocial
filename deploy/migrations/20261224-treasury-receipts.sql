-- Apply before configuring a shared Patrons wallet. Preserve all original orders.
CREATE TABLE IF NOT EXISTS treasury_receipts (
  network_id BIGINT UNSIGNED NOT NULL,
  tx_hash CHAR(66) CHARACTER SET ascii NOT NULL,
  purpose VARCHAR(24) NOT NULL,
  PRIMARY KEY (network_id, tx_hash)
) ENGINE=InnoDB;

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
