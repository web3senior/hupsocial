-- Hup's fee on swaps between ETH and LYX, set from the admin page (Swap Fee).
-- Idempotent: safe to re-run. Until it is applied, swaps charge the rate in src/config/swap.js.
CREATE TABLE IF NOT EXISTS swap_settings (
  name VARCHAR(64) NOT NULL,
  value VARCHAR(255) NOT NULL,
  updated_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='Swaps: settings from the admin';
