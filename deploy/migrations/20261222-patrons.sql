-- Apply after user_roles. Set PATRONS_TREASURY_ADDRESS to the
-- receiving wallet and PATRONS_CHAIN_IDS to approved mainnet IDs, e.g. 42.
CREATE TABLE IF NOT EXISTS user_roles (
  wallet_address VARCHAR(64) NOT NULL,
  role VARCHAR(32) NOT NULL,
  granted_by VARCHAR(64) NOT NULL,
  note VARCHAR(255),
  granted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (wallet_address, role)
);

CREATE TABLE IF NOT EXISTS patron_contributions (
  network_id BIGINT UNSIGNED NOT NULL,
  tx_hash CHAR(66) NOT NULL,
  wallet CHAR(42) NOT NULL,
  treasury CHAR(42) NOT NULL,
  amount_wei VARCHAR(78) NOT NULL,
  paid_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (network_id, tx_hash),
  INDEX (wallet, network_id),
  INDEX (paid_at)
);

CREATE TABLE IF NOT EXISTS patron_role_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  wallet VARCHAR(128) NOT NULL,
  role_id VARCHAR(64) NOT NULL,
  operation VARCHAR(16) NOT NULL,
  changed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TRIGGER IF NOT EXISTS patron_role_grant AFTER INSERT ON user_roles
FOR EACH ROW INSERT INTO patron_role_history (wallet, role_id, operation)
VALUES (NEW.wallet_address, NEW.role, 'grant');

CREATE TRIGGER IF NOT EXISTS patron_role_revoke AFTER DELETE ON user_roles
FOR EACH ROW INSERT INTO patron_role_history (wallet, role_id, operation)
VALUES (OLD.wallet_address, OLD.role, 'revoke');
