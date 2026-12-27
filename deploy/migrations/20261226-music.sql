-- Music: the AI artists people make, their songs and albums, songs that were made elsewhere and uploaded,
-- who likes them, how often they are played, and the limits the admin sets (admin page, Music).
-- Idempotent: safe to re-run. Until it is applied the Music page is empty and nobody can make a song.
CREATE TABLE IF NOT EXISTS music_artists (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  owner VARCHAR(64) NOT NULL COMMENT 'wallet, lowercase',
  name VARCHAR(40) NULL COMMENT 'NULL once removed, which frees the name',
  picture VARCHAR(768) NULL COMMENT 'ipfs:// reference',
  bio VARCHAR(200) NOT NULL DEFAULT '',
  voice VARCHAR(16) NOT NULL COMMENT 'ids from src/config/music.js',
  tone VARCHAR(16) NOT NULL,
  style VARCHAR(16) NOT NULL,
  status ENUM('live', 'hidden', 'removed') NOT NULL DEFAULT 'live' COMMENT 'hidden: taken down by Hup',
  created_at INT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (id),
  UNIQUE KEY uq_music_artists_name (name),
  KEY idx_music_artists_owner (owner, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Music: AI artists';

ALTER TABLE music_artists
  ADD COLUMN IF NOT EXISTS wallet VARCHAR(64) NULL COMMENT 'entered for its tips, lowercase; NULL: they go to its maker' AFTER style;

CREATE TABLE IF NOT EXISTS music_songs (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  artist_id INT UNSIGNED NOT NULL,
  owner VARCHAR(64) NOT NULL COMMENT 'wallet, lowercase',
  title VARCHAR(80) NOT NULL,
  language VARCHAR(16) NOT NULL,
  words TEXT NULL COMMENT 'NULL: no singing',
  status ENUM('making', 'ready', 'published', 'failed', 'hidden', 'removed') NOT NULL DEFAULT 'making' COMMENT 'hidden: taken down by Hup',
  problem VARCHAR(200) NULL COMMENT 'why making it failed, as told to its maker',
  provider_id VARCHAR(128) NULL COMMENT 'the order at the music model, to ask for it again',
  paid TINYINT(1) NOT NULL DEFAULT 0 COMMENT 'the music model charged for it',
  recording VARCHAR(768) NULL,
  seconds DECIMAL(6,1) NOT NULL DEFAULT 0,
  wave VARCHAR(80) NOT NULL DEFAULT '' COMMENT 'loudness, one base-36 character for each bar',
  likes INT UNSIGNED NOT NULL DEFAULT 0,
  plays INT UNSIGNED NOT NULL DEFAULT 0,
  created_at INT UNSIGNED NOT NULL COMMENT 'unix seconds',
  worked_at INT UNSIGNED NOT NULL COMMENT 'last sign of life while it is being made',
  published_at INT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY idx_music_songs_public (status, published_at),
  KEY idx_music_songs_artist (artist_id, status),
  KEY idx_music_songs_owner (owner, created_at),
  KEY idx_music_songs_day (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Music: songs';

-- An album is one artist's. Everyone sees it as soon as one of its songs is out.
CREATE TABLE IF NOT EXISTS music_albums (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT,
  artist_id INT UNSIGNED NOT NULL,
  owner VARCHAR(64) NOT NULL COMMENT 'wallet, lowercase',
  title VARCHAR(80) NOT NULL,
  picture VARCHAR(768) NULL COMMENT 'ipfs:// reference, NULL: a cover made from the picture of its artist',
  status ENUM('live', 'hidden') NOT NULL DEFAULT 'live' COMMENT 'hidden: taken down by Hup',
  created_at INT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (id),
  KEY idx_music_albums_artist (artist_id, status),
  KEY idx_music_albums_owner (owner, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Music: albums';

ALTER TABLE music_songs
  ADD COLUMN IF NOT EXISTS picture VARCHAR(768) NULL COMMENT 'ipfs:// reference of its own cover' AFTER words,
  ADD COLUMN IF NOT EXISTS album_id INT UNSIGNED NULL AFTER artist_id,
  ADD COLUMN IF NOT EXISTS album_place SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'its number in the album' AFTER album_id,
  ADD KEY IF NOT EXISTS idx_music_songs_album (album_id, album_place),
  ADD COLUMN IF NOT EXISTS featured_until INT UNSIGNED NULL COMMENT 'unix seconds: the end of its paid spot' AFTER published_at,
  ADD KEY IF NOT EXISTS idx_music_songs_featured (featured_until),
  ADD COLUMN IF NOT EXISTS model VARCHAR(32) NULL DEFAULT 'lyria-4' COMMENT 'the music model, an id from src/config/music.js; NULL: made elsewhere, and sent here as a file' AFTER words,
  ADD COLUMN IF NOT EXISTS ai TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'made with AI; of a song from elsewhere its owner says so' AFTER model,
  ADD COLUMN IF NOT EXISTS digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL COMMENT 'SHA-256 of the recording, so the same file is not taken twice' AFTER recording,
  ADD KEY IF NOT EXISTS idx_music_songs_digest (digest);

CREATE TABLE IF NOT EXISTS music_likes (
  wallet_address VARCHAR(64) NOT NULL,
  song_id INT UNSIGNED NOT NULL,
  created_at INT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (wallet_address, song_id),
  KEY idx_music_likes_song (song_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Music: liked songs';

-- One row for a listener, a song and a day. The listener is a keyed hash that changes every day, so it
-- cannot be followed or turned back into an address. Rows older than 30 days are dropped.
CREATE TABLE IF NOT EXISTS music_plays (
  day DATE NOT NULL,
  song_id INT UNSIGNED NOT NULL,
  listener CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  PRIMARY KEY (day, song_id, listener),
  KEY idx_music_plays_song (song_id, day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Music: who heard what, by day';

-- Tips that went straight from one wallet to another, as they were found onchain. Hup never held them.
CREATE TABLE IF NOT EXISTS music_tips (
  network_id INT UNSIGNED NOT NULL,
  tx_hash CHAR(66) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  artist_id INT UNSIGNED NOT NULL,
  song_id INT UNSIGNED NULL COMMENT 'the song it was given for',
  owner VARCHAR(64) NOT NULL COMMENT 'who made the artist',
  from_address VARCHAR(64) NOT NULL,
  to_address VARCHAR(64) NOT NULL COMMENT 'the maker, or the wallet they entered for the artist',
  amount_wei VARCHAR(80) NOT NULL,
  usd DECIMAL(12,2) NULL COMMENT 'what it was worth then',
  sent_at INT UNSIGNED NOT NULL COMMENT 'unix seconds',
  created_at INT UNSIGNED NOT NULL,
  PRIMARY KEY (network_id, tx_hash),
  KEY idx_music_tips_artist (artist_id, sent_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Music: tips for artists';

CREATE TABLE IF NOT EXISTS music_feature_orders (
  id CHAR(32) NOT NULL,
  song_id INT UNSIGNED NOT NULL,
  buyer CHAR(42) NOT NULL,
  pay_to CHAR(42) NOT NULL,
  network_id INT UNSIGNED NOT NULL,
  amount_wei VARCHAR(80) NOT NULL,
  price_usd DECIMAL(10,2) NOT NULL,
  coin_usd_price DOUBLE NOT NULL,
  days SMALLINT UNSIGNED NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  expires_at BIGINT UNSIGNED NOT NULL,
  tx_hash CHAR(66) DEFAULT NULL,
  paid_at BIGINT UNSIGNED DEFAULT NULL,
  featured_until BIGINT UNSIGNED DEFAULT NULL COMMENT 'when the spot ended after this payment',
  PRIMARY KEY (id),
  UNIQUE KEY uq_music_feature_tx (network_id, tx_hash),
  KEY idx_music_feature_paid (paid_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Music: paid spots in the Featured row';

-- One payment is for one song made here. An order that is paid and has no song_id is still good for one.
CREATE TABLE IF NOT EXISTS music_song_orders (
  id CHAR(32) NOT NULL,
  song_id INT UNSIGNED NULL COMMENT 'the song it paid for; NULL again when making that one failed',
  buyer CHAR(42) NOT NULL,
  model VARCHAR(32) NOT NULL COMMENT 'the music model, an id from src/config/music.js',
  song TEXT NULL COMMENT 'JSON: the song it was opened for, until that is started',
  pay_to CHAR(42) NOT NULL,
  network_id INT UNSIGNED NOT NULL,
  amount_wei VARCHAR(80) NOT NULL,
  price_usd DECIMAL(10,2) NOT NULL,
  coin_usd_price DOUBLE NOT NULL,
  created_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  expires_at BIGINT UNSIGNED NOT NULL,
  tx_hash CHAR(66) DEFAULT NULL,
  paid_at BIGINT UNSIGNED DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_music_song_tx (network_id, tx_hash),
  UNIQUE KEY uq_music_song_song (song_id),
  KEY idx_music_song_buyer (buyer, paid_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Music: paid songs';

CREATE TABLE IF NOT EXISTS music_settings (
  name VARCHAR(64) NOT NULL,
  value VARCHAR(255) NOT NULL,
  updated_at BIGINT UNSIGNED NOT NULL COMMENT 'unix seconds',
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Music: settings from the admin';
