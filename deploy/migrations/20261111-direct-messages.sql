-- Private messages (the Messages tab of the chat dock). Tunnel's model with this database where
-- the chain was. A message is sealed in the browser; its ciphertext is stored in its row, and a
-- sealed attachment goes to Hup's own object storage (never IPFS, where a copy could outlive a delete).
--
-- dm_keys is the ONLY table that names a wallet: it is the public directory people are found in.
-- Nothing else may ever hold a wallet, a chat_users id, a session or an IP beside a topic, a
-- sender key or a contacts key. That one edge is what would turn the topic list into a social graph.

-- wallet -> the public half of its messages key, with the wallet's own signature over it
CREATE TABLE IF NOT EXISTS dm_keys (
  wallet VARCHAR(42) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  public_key VARCHAR(132) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  binding_signature TEXT NOT NULL,
  possession_signature VARCHAR(132) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  chain_id INT UNSIGNED NULL,
  issued_at BIGINT UNSIGNED NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (wallet)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- Sealed attachments in Hup's object storage, and the conversation key each was uploaded for,
-- so a delete can only ever remove what its own sender put there
CREATE TABLE IF NOT EXISTS dm_media (
  object_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  uploader_key CHAR(42) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  size INT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (object_key),
  KEY idx_uploader (uploader_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- One row per message: which conversation, which per-conversation key sent it, and the sealed
-- envelope itself ({v, iv, ciphertext} as JSON). digest is the envelope's SHA-256. A deleted row
-- keeps its id and timestamp; its sender and envelope are cleared.
CREATE TABLE IF NOT EXISTS dm_messages (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  topic CHAR(66) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  sender_key CHAR(42) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  digest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  envelope MEDIUMTEXT CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  size INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  edited_at DATETIME(3) NULL,
  deleted_at DATETIME(3) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uniq_topic_digest (topic, digest),
  KEY idx_topic_id (topic, id),
  KEY idx_edited (edited_at),
  KEY idx_deleted (deleted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- A wallet's sealed contacts list, filed under an address derived from its messages key
CREATE TABLE IF NOT EXISTS dm_vaults (
  owner_key CHAR(42) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ciphertext MEDIUMTEXT NOT NULL,
  version BIGINT UNSIGNED NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (owner_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- "Someone wrote to you": a blob only the recipient can open, saying who. The recipient is in
-- the clear here because that is how it is found; the sender is inside the blob.
CREATE TABLE IF NOT EXISTS dm_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  recipient VARCHAR(42) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  payload VARCHAR(258) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  KEY idx_recipient (recipient, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
