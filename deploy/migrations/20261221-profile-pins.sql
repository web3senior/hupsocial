CREATE TABLE IF NOT EXISTS profile_pins (
  wallet_address VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  network_id BIGINT UNSIGNED NOT NULL,
  post_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (wallet_address)
) ENGINE=InnoDB;
