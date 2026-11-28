-- Hup Skills (/agents/skills): one row per answered skill call, paid over x402 or free. Payment
-- replay protection lives onchain (each EIP-3009 authorization nonce is single-use) and in the
-- facilitator, so this table is the audit trail and the source of the catalog's call counts only.

CREATE TABLE IF NOT EXISTS skill_calls (
  id          BIGINT UNSIGNED  NOT NULL AUTO_INCREMENT,
  endpoint    VARCHAR(48)      NOT NULL COMMENT 'endpoint id from config/skills.js',
  chain_id    VARCHAR(16)      NULL     COMMENT 'chain the call asked about (501 = Solana)',
  status      ENUM('settled','unsettled','failed','free') NOT NULL,
  payer       VARCHAR(64)      NULL     COMMENT 'lowercased payer address from the settlement',
  amount_usd  DECIMAL(12,6)    NOT NULL DEFAULT 0,
  network     VARCHAR(32)      NULL     COMMENT 'CAIP-2 payment network, e.g. eip155:8453',
  tx_hash     VARCHAR(100)     NULL     COMMENT 'settlement transaction',
  latency_ms  INT UNSIGNED     NULL,
  created_at  TIMESTAMP        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_skill_calls_endpoint_time (endpoint, created_at),
  KEY idx_skill_calls_payer (payer)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Hup Skills call log: x402 settlements and free calls';
