/**
 * @file lib/dm/dmSignature.js
 * @description The exact string a conversation key signs to act on the messages API, and the
 * limits both sides hold to. Built in one place because the browser signs it and the server
 * re-reads it. Free of server imports so the dock can import it.
 *
 * No request to the messages API carries a wallet session: a write is authorized by a key
 * derived for one conversation (or for the contacts list), which is the whole of what the server
 * learns about who sent it.
 */

export const DM_SIGNATURE_MAX_AGE_MS = 5 * 60 * 1000

export const TOPIC_PATTERN = /^0x[0-9a-f]{64}$/
export const KEY_ADDRESS_PATTERN = /^0x[0-9a-f]{40}$/

// How many topics one read may name: a wallet's conversations, in pages of this size
export const DM_TOPICS_MAX = 100
export const DM_PAGE_LIMIT = 40
// A sealed message as it is stored: {v, iv, ciphertext} as JSON, the ciphertext in hex. Room for
// a full-length body, a quote and an attachment's description, with the waveform a recording carries
export const DM_ENVELOPE_MAX_CHARS = 96 * 1024
// AES-GCM adds a 16-byte tag to what it seals
export const DM_SEAL_OVERHEAD_BYTES = 16
// One attachment before sealing: the largest file the public room takes (lib/chatFiles.js). It is
// sealed and opened whole, in memory, so this is also what a phone has to hold twice over
export const DM_ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024
// A sealed attachment's name in Hup's object storage
export const DM_MEDIA_KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.bin$/
export const DM_VAULT_MAX_CHARS = 512 * 1024
// A sealed request is 82 bytes; hex with its prefix
export const DM_REQUEST_MAX_CHARS = 2 + 2 * 128

/**
 * @param {string} action What is being asked: 'send', 'edit', 'delete', 'media', 'vault'.
 * @param {Array<string|number>} fields What the action is bound to, in the order the route reads them.
 * @param {number} issuedAt Milliseconds; the server refuses a signature older than DM_SIGNATURE_MAX_AGE_MS.
 */
export const dmActionMessage = (action, fields, issuedAt) => ['hup-dm:v1', action, ...fields.map(String), String(issuedAt)].join('\n')
