/**
 * @file lib/deviceSeal.js
 * @description Seals secrets to this browser. The AES-GCM key is one this browser made for itself
 * and holds in IndexedDB as a non-extractable CryptoKey: no script can read its bytes, only ask the
 * browser to use it. So a sealed blob in localStorage is worthless anywhere else — a storage dump,
 * a synced or copied profile — though code running on this origin can still use the key, as it
 * could any key here.
 *
 * The database keeps the name it had when only agent keys used it (lib/agentKeys.js), so keys
 * sealed before it was shared still open.
 */

import { ethers } from 'ethers'

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''

// --- Device key ---

const DB_NAME = `${prefix}hup-agent-keys`
const STORE = 'keys'
const DEVICE_KEY_ID = 'device'

const request = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })

const openDb = () => {
  const open = indexedDB.open(DB_NAME, 1)
  open.onupgradeneeded = () => open.result.createObjectStore(STORE)
  return request(open)
}

let deviceKeyPromise = null

/** This browser's own AES-GCM key, made on first use. Non-extractable, so it never leaves IndexedDB. */
const deviceKey = () => {
  deviceKeyPromise ??= (async () => {
    const db = await openDb()
    const existing = await request(db.transaction(STORE).objectStore(STORE).get(DEVICE_KEY_ID))
    if (existing) return existing
    const created = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    await request(db.transaction(STORE, 'readwrite').objectStore(STORE).put(created, DEVICE_KEY_ID))
    return created
  })().catch((error) => {
    deviceKeyPromise = null
    throw error
  })
  return deviceKeyPromise
}

// --- Sealing ---

const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))

/**
 * @param {string} hex 0x-prefixed bytes, such as a private key.
 * @param {Uint8Array} [additionalData] Authenticated context required again when opening.
 * @returns {Promise<string>} A JSON blob only this browser can open.
 */
export const sealToDevice = async (hex, additionalData) => {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, await deviceKey(), ethers.getBytes(hex)))
  return JSON.stringify({ v: 1, iv: toBase64(iv), data: toBase64(data) })
}

/**
 * Throws when the blob was sealed by another browser or the device key is gone (site data partly
 * cleared).
 * @param {string} stored A blob from sealToDevice.
 * @param {Uint8Array} [additionalData] The original authenticated context.
 * @returns {Promise<string>} The 0x-prefixed bytes.
 */
export const unsealFromDevice = async (stored, additionalData) => {
  const { iv, data } = JSON.parse(stored)
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv), additionalData }, await deviceKey(), fromBase64(data))
  return ethers.hexlify(new Uint8Array(plain))
}
