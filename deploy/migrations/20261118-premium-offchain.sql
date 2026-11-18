-- Hup Premium, offchain: the price list and the orders that pay for terms without HupPremium.
-- Idempotent: safe to re-run. Requires cidex/scripts/add-premium.sql, add-premium-tokens.sql and
-- add-premium-complimentary.sql, which created the three tables this sale keeps writing to.
--
-- A buyer sends any Hup mainnet's own coin to PREMIUM_TREASURY_ADDRESS, and the app checks the
-- transfer onchain (src/lib/premiumShop.js). The result lands in the SAME tables cidex fills from
-- the old contracts, under one sentinel deployment:
--
--   premium_subscriptions  network_id = 0, contract_address = 'offchain' -- one row per account,
--                          holding the offchain term and the complimentary flag.
--   premium_purchases      contract_address = 'offchain', network_id = the chain the coin was paid
--                          on (0 for an admin grant), so revenue stays per chain.
--   premium_complimentary_log  network_id = 0, contract_address = 'offchain'.
--
-- So the badge, the leaderboard count, achievements and active-wallet reads keep working
-- unchanged, and terms already bought from HupPremium on LUKSO and Arc stay honoured: a new term
-- starts from the furthest expiry the account holds anywhere.

-- ---------------------------------------------------------------------------
-- 1. Price list, in US dollars. A quote converts it into the chosen chain's coin at the price of
--    the moment. Seeded with the prices HupPremium sold at: $6 a month, $60 a year.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS premium_offchain_plans (
  plan_id     TINYINT UNSIGNED NOT NULL,
  -- Seconds of premium the plan grants
  duration    INT UNSIGNED     NOT NULL,
  price_usd   DECIMAL(10,2)    NOT NULL,
  enabled     TINYINT(1)       NOT NULL DEFAULT 1,
  updated_at  TIMESTAMP        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (plan_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Hup Premium: offchain plan prices in USD';

INSERT IGNORE INTO premium_offchain_plans (plan_id, duration, price_usd, enabled) VALUES
  (1, 2592000, 6.00, 1),
  (2, 31536000, 60.00, 1);

-- ---------------------------------------------------------------------------
-- 2. Orders. A quote fixes the coin amount for 15 minutes; the transfer that pays it is unique
--    per chain, so one payment can never buy two terms.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS premium_orders (
  id             CHAR(32)         NOT NULL,
  buyer          CHAR(42)         NOT NULL,
  -- Differs from buyer on a gift
  recipient      CHAR(42)         NOT NULL,
  plan_id        TINYINT UNSIGNED NOT NULL,
  -- Copied from the plan at quote time, so a later price-list edit cannot change a paid order
  duration       INT UNSIGNED     NOT NULL,
  network_id     INT UNSIGNED     NOT NULL,
  amount_wei     VARCHAR(80)      NOT NULL,
  price_usd      DECIMAL(10,2)    NOT NULL,
  coin_usd_price DOUBLE           NOT NULL,
  created_at     INT UNSIGNED     NOT NULL,
  expires_at     INT UNSIGNED     NOT NULL,
  tx_hash        CHAR(66)         NULL,
  paid_at        INT UNSIGNED     NULL,
  -- The term's end after this order was applied
  term_expires_at INT UNSIGNED    NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_premium_orders_tx (network_id, tx_hash),
  KEY idx_premium_orders_buyer (buyer, created_at),
  KEY idx_premium_orders_recent (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Hup Premium: offchain purchases paid in any Hup mainnet coin';
