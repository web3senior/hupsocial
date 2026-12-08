-- Hup Island: tips between islanders (lib/islandTips.js). A tip is a plain LYX transfer on LUKSO
-- from the tipper's wallet to the islander's; Hup only keeps the record, once per transaction, after
-- checking the transfer onchain, and tells the islander who tipped them.

CREATE TABLE IF NOT EXISTS island_tips (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  network_id INT UNSIGNED NOT NULL,
  tx_hash CHAR(66) NOT NULL,
  from_address VARCHAR(42) NOT NULL,
  to_address VARCHAR(42) NOT NULL,
  amount_wei VARCHAR(78) NOT NULL COMMENT 'LYX, in wei',
  usd DECIMAL(12, 2) NULL COMMENT 'what it was worth when reported; NULL when no price was available',
  sent_at BIGINT UNSIGNED NOT NULL COMMENT 'block time, unix seconds',
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (id),
  UNIQUE KEY uq_tx (network_id, tx_hash),
  KEY idx_to (to_address, sent_at),
  KEY idx_from (from_address, sent_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Hup Island: LYX tips between islanders';
