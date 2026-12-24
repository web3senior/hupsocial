-- Run after 20261223-patron-funding.sql. Until then /patrons leaves out the goal's purpose and
-- the funding updates.
ALTER TABLE patron_funding
  ADD COLUMN IF NOT EXISTS purpose VARCHAR(140) NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS patron_updates (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  body VARCHAR(280) NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL,
  INDEX (created_at)
);
