-- Table comments for every chat table, so the schema explains itself in any SQL client.
-- Comments only: no column, index or data changes, safe to run more than once.
--
-- Two systems live here:
--   chat_*  the chat dock's public room (the Chat tab): plain rows, moderated, keyed by chat_users
--   dm_*    private messages (the Messages tab): sealed in the browser; only dm_keys names a wallet
-- Plus two tables from an earlier chat that no code reads any more (chats, chat_burner_sessions).

-- --- Public room (chat dock, Chat tab) ---

ALTER TABLE chat_users COMMENT = 'Public room: one row per wallet that has used the chat dock. Holds its role (member or moderator), any ban (banned_until, banned_by, ban_reason), and presence: last_seen_at for the online list, typing_at for typing indicators. Every other chat_* table points here by id.';

ALTER TABLE chat_messages COMMENT = 'Public room: every message posted, as plain text or a GIF, image, file or voice note (file_* columns). room is always ''global'' today. reply_to threads a reply; views is a cached count of chat_message_views. edited_at and reacted_at let clients poll for changes; deleted_at and deleted_by soft-delete, including moderator removals.';

ALTER TABLE chat_reactions COMMENT = 'Public room: emoji reactions, one row per message, user and emoji. Adding or removing one bumps chat_messages.reacted_at so open clients pick up the change. Rows go when their message is deleted.';

ALTER TABLE chat_reads COMMENT = 'Public room: how far each user has read in each room (last_read_id), shared across all their devices so the unread badge agrees everywhere.';

ALTER TABLE chat_message_views COMMENT = 'Public room: who has seen each message, one row per message and viewer, deduplicated by the primary key. chat_messages.views is recounted from here. Rows go when their message is deleted.';

-- --- Private messages (chat dock, Messages tab) ---

ALTER TABLE dm_keys COMMENT = 'Private messages: the public directory, wallet to the public half of its messages key, with the wallet''s binding and possession signatures. The ONLY dm_* table that may name a wallet; nothing else may ever sit beside a topic, sender key or contacts key.';

ALTER TABLE dm_messages COMMENT = 'Private messages: one sealed envelope per message, sealed in the browser. topic is the conversation, sender_key a per-conversation key, not a wallet; digest (SHA-256 of the envelope) stops duplicates. A delete keeps the id and time and clears the sender and envelope.';

ALTER TABLE dm_media COMMENT = 'Private messages: sealed attachments in Hup''s own object storage (never IPFS, where a copy could outlive a delete), filed with the conversation key that uploaded them so only their own sender can remove them.';

ALTER TABLE dm_vaults COMMENT = 'Private messages: each user''s contacts list, encrypted in the browser and filed under an address derived from their messages key, never their wallet. A save must be signed by that key and only lands if its version is newer, so devices cannot overwrite each other.';

ALTER TABLE dm_requests COMMENT = 'Private messages: "someone wrote to you" notices. The recipient wallet is in the clear so it can be found; who wrote is sealed inside payload, readable only by the recipient.';

-- --- Legacy (no code reads these; kept until a cleanup drops them) ---
-- Last on purpose: a database created after these were retired has neither table, and MariaDB
-- before 10.5 has no ALTER TABLE IF EXISTS, so an error from these two lines is expected there
-- and leaves everything above applied.

ALTER TABLE chats COMMENT = 'LEGACY, unused: the earlier stealth-address chat, with an AES key wrapped for the recipient and the body on IPFS. No code reads or writes it; superseded by dm_messages. Safe to drop once confirmed empty everywhere.';

ALTER TABLE chat_burner_sessions COMMENT = 'LEGACY, unused: burner signing keys authorised by an owner wallet for the earlier chat. No code reads or writes it. Safe to drop once confirmed empty everywhere.';
