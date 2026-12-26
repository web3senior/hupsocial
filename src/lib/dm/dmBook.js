/**
 * @file lib/dm/dmBook.js
 * @description A wallet's contacts list: who it talks to and the keys those conversations were
 * opened with. Sealed in the browser and stored as one blob the server cannot read, filed under
 * an address derived from the messages key.
 *
 *   { contacts: [{ address, keys: [publicKey…], addedAt }], ignored: [address…], pinned: [address…],
 *     recoverySeen: true }
 *
 * `pinned` keeps chosen conversations at the top of the list, newest pin first. It lives in the
 * sealed list so it follows the wallet to every device and the server never learns who it is.
 * `recoverySeen` is there once the reader has been shown the recovery code, or has waved it off,
 * so no other device offers it again.
 *
 * A contact keeps every key it has been seen with, oldest first. A peer who starts over with a
 * new passphrase publishes a new key, which opens a new room; the old room, and its history,
 * stays readable under the key on record.
 */

import { sameAddress } from '@/lib/address'
import { fetchDmVault, isDmConflict, saveDmVault } from '@/lib/dm/dmApi'
import { openJson, sealJson } from '@/lib/dm/dmEnvelope'
import { cleanPublicKey, deriveContactsKey, deriveContactsSeed, deriveRoom, deriveSavedRoom, deriveTopicSenderKey } from '@/lib/dm/dmKeys'

export const EMPTY_BOOK = Object.freeze({ contacts: [], ignored: [], pinned: [] })

// Telegram's cap: past a handful, a pinned section stops being the short list it is for
export const MAX_PINNED = 5

const cleanAddress = (value) => (typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value) ? value.toLowerCase() : null)

/** Whatever was stored, held to the shape the rest of the app reads. */
const cleanBook = (raw) => {
  const seen = new Set()
  const contacts = []
  for (const entry of Array.isArray(raw?.contacts) ? raw.contacts : []) {
    const address = cleanAddress(entry?.address)
    if (!address || seen.has(address)) continue
    seen.add(address)
    const keys = [...new Set((Array.isArray(entry.keys) ? entry.keys : []).map(cleanPublicKey).filter(Boolean))]
    contacts.push({ address, keys, addedAt: Number(entry.addedAt) || 0 })
  }
  const ignored = [...new Set((Array.isArray(raw?.ignored) ? raw.ignored : []).map(cleanAddress).filter(Boolean))]
  // Only conversations still on the list can stay pinned, and never more than the cap
  const pinned = [...new Set((Array.isArray(raw?.pinned) ? raw.pinned : []).map(cleanAddress).filter((address) => address && seen.has(address)))].slice(0, MAX_PINNED)
  return { contacts, ignored, pinned, ...(raw?.recoverySeen === true ? { recoverySeen: true } : {}) }
}

/** @returns {Promise<{book: {contacts: object[], ignored: string[]}, version: number}>} */
export async function loadBook(dmKey) {
  const stored = await fetchDmVault(deriveContactsKey(dmKey).address)
  if (!stored.ciphertext) return { book: EMPTY_BOOK, version: 0 }
  const opened = await openJson(deriveContactsSeed(dmKey), stored.ciphertext)
  // A blob this key cannot open was written under another password; it is left where it is
  if (!opened) throw Object.assign(new Error('Your conversations could not be opened with this password'), { code: 'BOOK_UNREADABLE' })
  return { book: cleanBook(opened), version: stored.version }
}

/**
 * Applies a change to the newest stored list and saves it. A save that lost to another device is
 * replayed once on top of what that device wrote.
 * @param {string} dmKey
 * @param {(book: object) => object} change Pure: called again on a conflict.
 * @param {{book: object, version: number}} current What this device last saw.
 * @returns {Promise<{book: object, version: number}>}
 */
export async function updateBook(dmKey, change, current) {
  let base = current
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const book = cleanBook(change(base.book))
    const version = base.version + 1
    try {
      await saveDmVault(deriveContactsKey(dmKey).privKeyHex, { ciphertext: await sealJson(deriveContactsSeed(dmKey), book), version })
      return { book, version }
    } catch (error) {
      if (!isDmConflict(error) || attempt > 0) throw error
      base = await loadBook(dmKey)
    }
  }
  throw new Error('Could not save your contacts')
}

// --- Changes ---

/** Adds a contact, or a newly seen key to one already there. */
export const withContact = (address, publicKey) => (book) => {
  const wallet = cleanAddress(address)
  const key = cleanPublicKey(publicKey)
  if (!wallet) return book
  const existing = book.contacts.find((contact) => contact.address === wallet)
  const ignored = book.ignored.filter((entry) => entry !== wallet)
  if (!existing) return { ...book, contacts: [...book.contacts, { address: wallet, keys: key ? [key] : [], addedAt: Date.now() }], ignored }
  if (!key || existing.keys.includes(key)) return { ...book, ignored }
  return { ...book, contacts: book.contacts.map((contact) => (contact === existing ? { ...contact, keys: [...contact.keys, key] } : contact)), ignored }
}

/** Takes a conversation off the list and stops its requests from coming back. */
export const withoutContact = (address) => (book) => {
  const wallet = cleanAddress(address)
  if (!wallet) return book
  return {
    ...book,
    contacts: book.contacts.filter((contact) => contact.address !== wallet),
    ignored: [...new Set([...book.ignored, wallet])],
    pinned: (book.pinned ?? []).filter((entry) => entry !== wallet),
  }
}

/** Pins a conversation to the top of the list (newest pin first), or unpins it. */
export const withPinned = (address, on) => (book) => {
  const wallet = cleanAddress(address)
  if (!wallet) return book
  const rest = (book.pinned ?? []).filter((entry) => entry !== wallet)
  return { ...book, pinned: on ? [wallet, ...rest].slice(0, MAX_PINNED) : rest }
}

/** Notes that the recovery code has been offered, so it is not offered again. */
export const withRecoverySeen = () => (book) => ({ ...book, recoverySeen: true })

// --- Rooms ---

const roomCache = new Map()

/**
 * Every room a conversation has lived in, oldest first; the last is the one to write in.
 * @param {string} dmKey
 * @param {string} me The reader's wallet.
 * @param {{address: string, keys: string[]}} contact
 * @returns {Array<{topic: string, contentSeed: string, sender: {privKeyHex: string, address: string}, publicKey: string|null}>}
 */
export function roomsFor(dmKey, me, contact) {
  const saved = sameAddress(contact.address, me)
  const cacheKey = `${dmKey}:${contact.address}:${saved ? 'saved' : contact.keys.join(',')}`
  if (roomCache.has(cacheKey)) return roomCache.get(cacheKey)

  const build = (room, publicKey) => ({ ...room, sender: deriveTopicSenderKey(dmKey, room.topic), publicKey })
  const rooms = saved ? [build(deriveSavedRoom(dmKey), null)] : contact.keys.map((publicKey) => build(deriveRoom(dmKey, publicKey), publicKey))
  if (roomCache.size > 2000) roomCache.clear()
  roomCache.set(cacheKey, rooms)
  return rooms
}

/** Lets go of every room's keys, when messages are locked. */
export const forgetRooms = () => roomCache.clear()
