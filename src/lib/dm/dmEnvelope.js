/**
 * @file lib/dm/dmEnvelope.js
 * @description Sealing and opening what a private conversation carries: the message payload, its
 * attachments, the contacts list, and the sealed request that tells a stranger "I wrote to you".
 * AES-256-GCM throughout, a fresh random IV per encryption.
 *
 * Pure module: ethers and WebCrypto only. src/tests/dm imports it directly.
 */

import { ethers } from 'ethers'

const IV_LENGTH = 12
export const ENVELOPE_VERSION = 1

const subtle = () => globalThis.crypto.subtle

const importSeed = (seedHex, usages) => subtle().importKey('raw', ethers.getBytes(seedHex), 'AES-GCM', false, usages)

/* The topic rides along as authenticated data, so a ciphertext lifted into another conversation
   fails to open even if the two ever shared a key. */
const topicBinding = (topic) => ethers.toUtf8Bytes(`hup-dm:v1:${String(topic).toLowerCase()}`)

// --- Message payloads ---

/**
 * @param {string} seedHex The room's content seed.
 * @param {string} topic The room's topic.
 * @param {object} payload What the peer will read.
 * @returns {Promise<{v: number, iv: string, ciphertext: string}>} The envelope that is pinned.
 */
export async function sealPayload(seedHex, topic, payload) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  const key = await importSeed(seedHex, ['encrypt'])
  const ciphertext = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: topicBinding(topic) }, key, ethers.toUtf8Bytes(JSON.stringify(payload)))
  return { v: ENVELOPE_VERSION, iv: ethers.hexlify(iv), ciphertext: ethers.hexlify(new Uint8Array(ciphertext)) }
}

/** @returns {Promise<object|null>} The payload, or null when this room's key does not open it. */
export async function openPayload(seedHex, topic, envelope) {
  try {
    if (envelope?.v !== ENVELOPE_VERSION || typeof envelope.iv !== 'string' || typeof envelope.ciphertext !== 'string') return null
    const key = await importSeed(seedHex, ['decrypt'])
    const plaintext = await subtle().decrypt(
      { name: 'AES-GCM', iv: ethers.getBytes(envelope.iv), additionalData: topicBinding(topic) },
      key,
      ethers.getBytes(envelope.ciphertext)
    )
    const payload = JSON.parse(ethers.toUtf8String(new Uint8Array(plaintext)))
    return payload && typeof payload === 'object' ? payload : null
  } catch {
    return null
  }
}

/**
 * Whether an opened payload may be shown as written by the key the server says sent it.
 *
 * Anyone can write into a topic, so the server's word on the sender is only a claim. Opening
 * under the room key proves one of the two parties wrote the payload; the sender key named
 * inside it must then be the key that relayed it, or the ciphertext was lifted from one sender
 * and posted again by another.
 */
export const isAuthentic = (payload, senderKey) =>
  typeof payload?.senderKey === 'string' && payload.senderKey.toLowerCase() === String(senderKey).toLowerCase()

/**
 * Drops every line that repeats an earlier one's ciphertext in the same topic. The IV is random
 * per encryption, so a shared one is the same ciphertext posted again.
 * @param {Array<{id: number|string, topic: string, iv?: string}>} lines Sorted or not; order is kept.
 */
export function dropReplays(lines) {
  const earliest = new Map()
  for (const line of lines) {
    if (!line?.iv || typeof line.id !== 'number') continue
    const key = `${line.topic}:${line.iv}`
    const current = earliest.get(key)
    if (!current || line.id < current.id) earliest.set(key, line)
  }
  return lines.filter((line) => !line?.iv || typeof line.id !== 'number' || earliest.get(`${line.topic}:${line.iv}`) === line)
}

// --- Attachments ---

/** @returns {Promise<{iv: string, data: Uint8Array}>} */
export async function sealBytes(seedHex, bytes) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  const key = await importSeed(seedHex, ['encrypt'])
  const data = await subtle().encrypt({ name: 'AES-GCM', iv }, key, bytes)
  return { iv: ethers.hexlify(iv), data: new Uint8Array(data) }
}

/** @returns {Promise<Uint8Array>} Throws when the key or the IV does not open the bytes. */
export async function openBytes(seedHex, ivHex, data) {
  const key = await importSeed(seedHex, ['decrypt'])
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: ethers.getBytes(ivHex) }, key, data))
}

// --- Contacts list ---

/** @returns {Promise<string>} A JSON string the server stores as it is. */
export async function sealJson(seedHex, value) {
  const { iv, data } = await sealBytes(seedHex, ethers.toUtf8Bytes(JSON.stringify(value)))
  return JSON.stringify({ v: ENVELOPE_VERSION, iv, ciphertext: ethers.hexlify(data) })
}

/** @returns {Promise<any|null>} */
export async function openJson(seedHex, sealed) {
  try {
    const envelope = JSON.parse(sealed)
    if (envelope?.v !== ENVELOPE_VERSION) return null
    return JSON.parse(ethers.toUtf8String(await openBytes(seedHex, envelope.iv, ethers.getBytes(envelope.ciphertext))))
  } catch {
    return null
  }
}

// --- Sealed requests ---
//
// A room is ECDH(mine, theirs), so a recipient can only find a conversation once they know who
// the peer is. The request carries exactly that, sealed to the recipient with a throwaway key:
//
//   payload = version ‖ ephemeralPub (compressed) ‖ iv ‖ AES-GCM(key, senderWallet)
//
// To everyone else it is 82 random-looking bytes filed under the recipient's address. The wallet
// inside is a claim; it is proven by the room, which only the real sender can write into.

const REQUEST_VERSION = 1
const REQUEST_KEY_LABEL = 'hup-dm-request-v1'
const COMPRESSED_KEY_LENGTH = 33
const HEADER_LENGTH = 1 + COMPRESSED_KEY_LENGTH

const importRequestKey = (secret, usages) =>
  subtle().importKey('raw', ethers.getBytes(ethers.keccak256(ethers.concat([secret, ethers.toUtf8Bytes(REQUEST_KEY_LABEL)]))), 'AES-GCM', false, usages)

/** @returns {Promise<string>} Hex payload. */
export async function sealRequest(recipientPublicKey, senderWallet) {
  const ephemeral = new ethers.SigningKey(ethers.hexlify(ethers.randomBytes(32)))
  const secret = ephemeral.computeSharedSecret(recipientPublicKey)
  const header = ethers.getBytes(ethers.concat([ethers.toBeHex(REQUEST_VERSION, 1), ephemeral.compressedPublicKey]))
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_LENGTH))
  const key = await importRequestKey(secret, ['encrypt'])
  const ciphertext = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: header }, key, ethers.getBytes(ethers.getAddress(senderWallet)))
  return ethers.hexlify(ethers.concat([header, iv, new Uint8Array(ciphertext)]))
}

/** @returns {Promise<string|null>} The claimed sender wallet, lowercase, or null when it was not sealed to us. */
export async function openRequest(privKeyHex, payload) {
  try {
    const bytes = ethers.getBytes(payload)
    if (bytes.length <= HEADER_LENGTH + IV_LENGTH || bytes[0] !== REQUEST_VERSION) return null
    const header = bytes.slice(0, HEADER_LENGTH)
    const iv = bytes.slice(HEADER_LENGTH, HEADER_LENGTH + IV_LENGTH)
    const priv = privKeyHex.startsWith('0x') ? privKeyHex : `0x${privKeyHex}`
    const secret = new ethers.SigningKey(priv).computeSharedSecret(bytes.slice(1, HEADER_LENGTH))
    const key = await importRequestKey(secret, ['decrypt'])
    const plaintext = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: header }, key, bytes.slice(HEADER_LENGTH + IV_LENGTH)))
    return plaintext.length === 20 ? ethers.hexlify(plaintext).toLowerCase() : null
  } catch {
    return null
  }
}
