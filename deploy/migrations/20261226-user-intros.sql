-- Talking intro: what a person's picture says on their profile page, as a small hologram, set through
-- a signed message. One row per wallet; taking the intro down deletes it.
-- voice: 'own' for the person's recording, one of Hup's reading voices (src/config/intro.js), or
-- 'device' when each visitor's own device reads the text. recording: the MP3 in Hup's own storage,
-- NULL for 'device'. locale: the language it is read in. light and base are how the hologram looks.
-- updated_at is unix seconds.
CREATE TABLE IF NOT EXISTS user_intros (
  wallet_address VARCHAR(42) NOT NULL,
  content VARCHAR(500) NOT NULL,
  voice VARCHAR(48) NOT NULL,
  recording VARCHAR(255) NULL,
  seconds DECIMAL(4,1) UNSIGNED NOT NULL,
  locale VARCHAR(16) NOT NULL,
  light VARCHAR(16) NOT NULL,
  base VARCHAR(16) NOT NULL,
  updated_at BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (wallet_address)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='What people say on their profile page';
