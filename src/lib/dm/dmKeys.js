/**
 * @file lib/dm/dmKeys.js
 * @description Every key a private conversation uses, derived from one messages key. Ported from
 * Tunnel's tunnelKeys.js, with the database standing where the chain stood.
 *
 *   dmKey      = Key Vault v2 child "hup:dm:v1"             its public half is published per wallet
 *   secret     = ECDH(myDmKey, peerPublicKey)              never stored, never sent
 *   topic      = keccak256(secret ‖ "thread-id")           the conversation's public id
 *   contentKey = keccak256(secret ‖ "content-encryption")  a sibling: not derivable from the topic
 *   senderKey  = keccak256(dmKey ‖ label ‖ topic)          signs this one conversation's requests
 *   code       = keccak256(dmKey ‖ label ‖ wallet)[0..15]  opens messages when the password is lost
 *
 * The server stores topics and sender keys and never a wallet beside them. A sender key hangs off
 * the PRIVATE messages key, so neither the server nor the peer can tell that two conversations
 * belong to one person.
 *
 * Pure module: ethers only, no React, no Next, no network. src/tests/dm imports it directly.
 */

import { ethers } from 'ethers'

// Wire format. Changing any label silently breaks every existing conversation.
const THREAD_ID_LABEL = 'thread-id'
const CONTENT_KEY_LABEL = 'content-encryption'
const SAVED_ROOM_LABEL = 'hup-dm-saved-v1'
const SENDER_KEY_LABEL = 'hup-dm-sender-v1'
const CONTACTS_KEY_LABEL = 'hup-dm-contacts-v1'
const CONTACTS_SEAL_LABEL = 'hup-dm-contacts-seal-v1'
const POSSESSION_LABEL = 'hup-dm-key-v1'
const RECOVERY_CODE_LABEL = 'hup-dm-recovery-code-v1'
const RECOVERY_SEED_LABEL = 'hup-dm-recovery-seed-v1'
const RECOVERY_SLOT_LABEL = 'hup-dm-recovery-slot-v1'
const RECOVERY_SEAL_LABEL = 'hup-dm-recovery-seal-v1'

const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n

const normalizePriv = (privKeyHex) => (privKeyHex.startsWith('0x') ? privKeyHex : `0x${privKeyHex}`)

const label = (text) => ethers.toUtf8Bytes(text)

/* A keccak digest lands outside [1, n) about once in 2^128 draws; ethers throws rather than
   reducing, so rehash instead of producing a key that only fails for one unlucky account. */
function deriveScalar(privKeyHex, text, context = '0x') {
  let candidate = ethers.keccak256(ethers.concat([normalizePriv(privKeyHex), label(text), context]))
  while (BigInt(candidate) === 0n || BigInt(candidate) >= SECP256K1_N) candidate = ethers.keccak256(candidate)
  return candidate
}

const keyPair = (privKeyHex) => ({ privKeyHex, address: ethers.computeAddress(new ethers.SigningKey(privKeyHex)).toLowerCase() })

const roomFromSecret = (secret) => ({
  topic: ethers.keccak256(ethers.concat([secret, label(THREAD_ID_LABEL)])),
  contentSeed: ethers.keccak256(ethers.concat([secret, label(CONTENT_KEY_LABEL)])),
})

// --- Public keys ---

/** The uncompressed 0x04… public key of a private key: the form the registry holds. */
export const publicKeyOf = (privKeyHex) => new ethers.SigningKey(normalizePriv(privKeyHex)).publicKey

/** A registry value as an uncompressed 0x04… key, or null when it is not a point on the curve. */
export function cleanPublicKey(value) {
  if (typeof value !== 'string' || !/^0x04[0-9a-fA-F]{128}$/.test(value)) return null
  try {
    return ethers.SigningKey.computePublicKey(value, false).toLowerCase()
  } catch {
    return null
  }
}

export const isSamePublicKey = (a, b) => {
  const left = cleanPublicKey(a)
  return Boolean(left) && left === cleanPublicKey(b)
}

// --- Rooms ---

/**
 * The room two people share. Both sides compute the same result from opposite inputs.
 * @param {string} privKeyHex Our messages key.
 * @param {string} peerPublicKey The peer's published key.
 * @returns {{topic: string, contentSeed: string}} The topic is public; the seed never leaves the browser.
 */
export function deriveRoom(privKeyHex, peerPublicKey) {
  const secret = new ethers.SigningKey(normalizePriv(privKeyHex)).computeSharedSecret(peerPublicKey)
  return roomFromSecret(secret)
}

/**
 * The room a wallet writes to itself: Saved Messages. There is no peer, so the secret is the
 * messages key's own. To the server it is one topic with one sender, which is also what a
 * conversation nobody answered looks like.
 */
export function deriveSavedRoom(privKeyHex) {
  return roomFromSecret(ethers.keccak256(ethers.concat([normalizePriv(privKeyHex), label(SAVED_ROOM_LABEL)])))
}

/**
 * The key that signs one conversation's sends, edits and deletes. Its address is what the server
 * stores as the sender, so it must not be computable from anything public: the topic is, the
 * messages key is not. Deterministic, so every device signs as the same sender.
 * @returns {{privKeyHex: string, address: string}}
 */
export function deriveTopicSenderKey(privKeyHex, topic) {
  return keyPair(deriveScalar(privKeyHex, SENDER_KEY_LABEL, ethers.getBytes(topic)))
}

// --- Contacts ---

/** The key whose address is the contacts list's storage slot; being able to sign as it is the authorization. */
export function deriveContactsKey(privKeyHex) {
  return keyPair(deriveScalar(privKeyHex, CONTACTS_KEY_LABEL))
}

/** The seed the contacts list is sealed under. A sibling of the contacts key, not a child of it. */
export function deriveContactsSeed(privKeyHex) {
  return ethers.keccak256(ethers.concat([normalizePriv(privKeyHex), label(CONTACTS_SEAL_LABEL)]))
}

// --- Recovery ---

// Crockford's: without I, L, O and U, nothing copied down by hand can be read two ways
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
// 120 bits: far past guessing, and still short enough to type from one screen into another
const CODE_CHARS = 24

/**
 * The code that opens messages without the password. Made from the messages key, so it is the same
 * one every time it is asked for; on its own it says nothing about the key.
 * @param {string} privKeyHex Our messages key.
 * @param {string} wallet
 * @returns {string} Six groups of four, joined by hyphens.
 */
export function deriveRecoveryCode(privKeyHex, wallet) {
  const digest = ethers.keccak256(ethers.concat([normalizePriv(privKeyHex), label(RECOVERY_CODE_LABEL), String(wallet).toLowerCase()]))
  const bits = BigInt(digest) >> BigInt(256 - CODE_CHARS * 5)
  const chars = Array.from({ length: CODE_CHARS }, (_, index) => CODE_ALPHABET[Number((bits >> BigInt((CODE_CHARS - 1 - index) * 5)) & 31n)])
  return chars.join('').match(/.{4}/g).join('-')
}

/**
 * What somebody typed, read as a code: in any case and spacing, with the letters people write for
 * digits. Null when it cannot be one.
 */
export function cleanRecoveryCode(input) {
  const code = String(input ?? '')
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
  if (code.length !== CODE_CHARS || [...code].some((char) => !CODE_ALPHABET.includes(char))) return null
  return code.match(/.{4}/g).join('-')
}

/**
 * Where the messages key is filed under a code, and what it is sealed with there. Bound to the
 * wallet, so a code typed under another account finds nothing.
 * @param {string} code As cleanRecoveryCode gives it.
 * @param {string} wallet
 * @returns {{slot: {privKeyHex: string, address: string}, sealSeed: string}}
 */
export function deriveRecoveryKeys(code, wallet) {
  const seed = ethers.keccak256(ethers.concat([label(RECOVERY_SEED_LABEL), label(code), String(wallet).toLowerCase()]))
  return {
    slot: keyPair(deriveScalar(seed, RECOVERY_SLOT_LABEL)),
    sealSeed: ethers.keccak256(ethers.concat([seed, label(RECOVERY_SEAL_LABEL)])),
  }
}

// --- Publishing a key ---

/**
 * What the wallet signs to say "this is my messages key". Senders check it before they encrypt,
 * so a server that swapped in a key of its own would be caught.
 * @param {{address: string, publicKey: string, issuedAt: number}} claim
 */
export const keyBindingMessage = ({ address, publicKey, issuedAt }) =>
  ['Hup messages key', '', `Wallet: ${String(address).toLowerCase()}`, `Key: ${String(publicKey).toLowerCase()}`, `Issued: ${issuedAt}`].join('\n')

const possessionDigest = ({ address, publicKey }) =>
  ethers.solidityPackedKeccak256(['string', 'address', 'bytes'], [POSSESSION_LABEL, address, publicKey])

/**
 * Proof that whoever publishes a key holds its private half. Without it anyone could publish
 * somebody else's key under their own wallet, and messages meant for them would open in that
 * other person's room.
 * @returns {string} 65-byte signature, hex.
 */
export function signPossession(privKeyHex, { address, publicKey }) {
  return new ethers.SigningKey(normalizePriv(privKeyHex)).sign(possessionDigest({ address, publicKey })).serialized
}

export function verifyPossession({ address, publicKey, signature }) {
  const key = cleanPublicKey(publicKey)
  if (!key || typeof signature !== 'string' || !ethers.isHexString(signature, 65)) return false
  try {
    return ethers.SigningKey.recoverPublicKey(possessionDigest({ address, publicKey }), signature).toLowerCase() === key
  } catch {
    return false
  }
}
