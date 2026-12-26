/**
 * @file lib/dm/dmKeyStore.js
 * @description Where an opened messages key is kept in this browser, and how it is let go.
 *
 * Two copies, one slot per wallet, so a wallet switch never reads another wallet's conversations:
 *   sessionStorage  the key itself, for this tab
 *   localStorage    the key sealed to this browser (lib/deviceSeal.js), so any later tab reopens
 *                   messages without the password
 *
 * The password is never kept: it also opens the in-app wallet and the agents' wallets, and the
 * messages key opens nothing but messages. The sealed copy has no deadline. It lasts until messages
 * are locked, the directory stops holding the key, or the site's data is cleared, and it is
 * worthless in any other browser.
 *
 * Every change is announced, in this tab and in the others, so a lock closes messages everywhere
 * at once and an unlock opens them everywhere.
 *
 * One thing outlives a lock: the public half of the key, as the directory shows it to everybody. A
 * directory that has another one by the next unlock means messages were started over elsewhere.
 */

import { sealToDevice, unsealFromDevice } from '@/lib/deviceSeal'
import { publicKeyOf } from '@/lib/dm/dmKeys'

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''
const SLOT = `${prefix}dm_key_`
const DEVICE_SLOT = `${prefix}dm_key_device_`
// Says this tab's key also had a copy on the device, so losing that copy means it was locked
const SHARED_SLOT = `${prefix}dm_shared_`
const PUBLIC_SLOT = `${prefix}dm_public_`

const walletOf = (address) => String(address).toLowerCase()
const slotFor = (wallet) => `${SLOT}${wallet}`
const deviceSlotFor = (wallet) => `${DEVICE_SLOT}${wallet}`
const sharedSlotFor = (wallet) => `${SHARED_SLOT}${wallet}`
const publicSlotFor = (wallet) => `${PUBLIC_SLOT}${wallet}`

// Binds the sealed key to the wallet it was kept for: moved to another wallet's slot, it will not open
const contextFor = (wallet) => new TextEncoder().encode(deviceSlotFor(wallet))

// --- Storage that may be blocked ---

const read = (storage, key) => {
  try {
    return globalThis[storage]?.getItem(key) ?? null
  } catch {
    return null
  }
}

const write = (storage, key, value) => {
  try {
    globalThis[storage].setItem(key, value)
    return true
  } catch {
    return false
  }
}

const remove = (storage, key) => {
  try {
    globalThis[storage]?.removeItem(key)
  } catch {
    // Blocked storage kept nothing to remove
  }
}

const walletsIn = (storage, slot) => {
  try {
    return Object.keys(globalThis[storage] ?? {})
      .filter((key) => key.startsWith(slot))
      .map((key) => key.slice(slot.length))
      .filter((wallet) => /^0x[0-9a-f]{40}$/.test(wallet))
  } catch {
    return []
  }
}

// --- Announcing a change ---

const listeners = new Set()
const announce = (wallet, { lockedElsewhere = false } = {}) => listeners.forEach((listener) => listener(wallet, { lockedElsewhere }))

/* Another tab moved the device copy. Gone, this tab's key goes too; a new one is this tab's to open,
   which restoreDmKey does when the panel asks. `key` is null when the whole storage was cleared. */
const onStorage = (event) => {
  if (event.key === null) {
    for (const wallet of walletsIn('sessionStorage', SLOT)) dropLockedElsewhere(wallet)
    return
  }
  if (!event.key.startsWith(DEVICE_SLOT)) return
  const wallet = event.key.slice(DEVICE_SLOT.length)
  if (event.newValue === null) dropLockedElsewhere(wallet)
  else announce(wallet)
}

/**
 * Tells the caller whenever a wallet's messages key is opened or let go, here or in another tab.
 * @param {(wallet: string, change: {lockedElsewhere: boolean}) => void} listener Called with the
 *   lowercase wallet; read the state again. `lockedElsewhere` when another tab did the locking.
 * @returns {() => void} Unsubscribe.
 */
export const subscribeDmKey = (listener) => {
  if (!listeners.size && typeof window !== 'undefined') window.addEventListener('storage', onStorage)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (!listeners.size && typeof window !== 'undefined') window.removeEventListener('storage', onStorage)
  }
}

// --- This tab ---

/** The messages key this tab holds for a wallet, or null. Never opens a prompt. */
export const readDmKey = (address) => (address ? read('sessionStorage', slotFor(walletOf(address))) : null)

const dropLockedElsewhere = (wallet) => {
  if (!read('sessionStorage', slotFor(wallet)) || !read('sessionStorage', sharedSlotFor(wallet))) return
  remove('sessionStorage', slotFor(wallet))
  remove('sessionStorage', sharedSlotFor(wallet))
  announce(wallet, { lockedElsewhere: true })
}

/**
 * Lets go of a key that was locked while this tab could not hear about it: a page brought back
 * from the browser's own cache gets no storage events for what it slept through.
 */
export const syncDmKey = (address) => {
  if (!address) return
  const wallet = walletOf(address)
  if (!read('localStorage', deviceSlotFor(wallet))) dropLockedElsewhere(wallet)
}

// --- This device ---

/** The public half of the key this browser last had open for a wallet, or null. */
export const lastDmPublicKey = (address) => (address ? read('localStorage', publicSlotFor(walletOf(address))) : null)

/** Whether this browser reopens messages on its own, so the password is not asked for again. */
export const isDmKeyRemembered = (address) => Boolean(address && read('localStorage', deviceSlotFor(walletOf(address))))

/**
 * Keeps an opened key: for this tab always, and sealed on the device where the browser allows it.
 * @param {string} address
 * @param {string} key 0x-prefixed private key.
 * @returns {Promise<boolean>} False when this browser keeps nothing at all, so messages cannot stay open.
 */
export const keepDmKey = async (address, key) => {
  const wallet = walletOf(address)
  if (!write('sessionStorage', slotFor(wallet), key)) return false
  write('localStorage', publicSlotFor(wallet), publicKeyOf(key).toLowerCase())
  try {
    const sealed = await sealToDevice(key, contextFor(wallet))
    // Locked while it was being sealed: the lock wins
    if (read('sessionStorage', slotFor(wallet)) !== key) return true
    if (write('localStorage', deviceSlotFor(wallet), JSON.stringify({ sealed, bound: true }))) write('sessionStorage', sharedSlotFor(wallet), '1')
  } catch {
    // No IndexedDB (a private window): messages still open, for this tab only
  }
  announce(wallet)
  return true
}

const readRecord = (wallet) => {
  try {
    const record = JSON.parse(read('localStorage', deviceSlotFor(wallet)) || 'null')
    return record?.sealed ? record : null
  } catch {
    return null
  }
}

const restoring = new Map()

const restore = async (wallet) => {
  const record = readRecord(wallet)
  if (!record) return null
  // Kept before the copy lost its deadline: one that had already lapsed asks once more
  if (record.expiresAt && !(record.expiresAt > Date.now())) {
    remove('localStorage', deviceSlotFor(wallet))
    return null
  }
  let key
  try {
    key = await unsealFromDevice(record.sealed, record.bound ? contextFor(wallet) : undefined)
  } catch {
    // Sealed by a device key that is gone: the password is asked for as before
    return null
  }
  // Locked while it was being opened: the lock wins
  if (readRecord(wallet)?.sealed !== record.sealed) return null
  if (!write('sessionStorage', slotFor(wallet), key)) return null
  write('sessionStorage', sharedSlotFor(wallet), '1')
  // An older copy is sealed again to its wallet, without the deadline
  if (!record.bound || record.expiresAt) await keepDmKey(wallet, key)
  else announce(wallet)
  return read('sessionStorage', slotFor(wallet))
}

/**
 * Reopens messages from the device copy. Never opens a prompt.
 * @returns {Promise<string|null>} The key, now kept for this tab too, or null when there is none.
 */
export const restoreDmKey = (address) => {
  if (!address || typeof window === 'undefined') return Promise.resolve(null)
  const wallet = walletOf(address)
  const kept = read('sessionStorage', slotFor(wallet))
  if (kept) return Promise.resolve(kept)
  if (!restoring.has(wallet)) restoring.set(wallet, restore(wallet).finally(() => restoring.delete(wallet)))
  return restoring.get(wallet)
}

// --- Locking ---

/** Locks messages for one wallet, in every tab of this browser. The password opens them again. */
export const lockDmKey = (address) => {
  if (!address) return
  const wallet = walletOf(address)
  remove('sessionStorage', slotFor(wallet))
  remove('sessionStorage', sharedSlotFor(wallet))
  remove('localStorage', deviceSlotFor(wallet))
  announce(wallet)
}

/** Locks messages for every wallet this browser has opened them for. */
export const lockAllDmKeys = () => {
  for (const wallet of new Set([...walletsIn('sessionStorage', SLOT), ...walletsIn('localStorage', DEVICE_SLOT)])) lockDmKey(wallet)
}
