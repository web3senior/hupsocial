/**
 * @file lib/dm/dmIdentity.js
 * @description The messages key in the browser: derived from Key Vault v2 under its own label,
 * so the same wallet and passphrase bring back the same conversations on any device.
 *
 * It is kept for the tab the way the in-app wallet's key is (lib/burnerStorage.js): one slot per
 * wallet in sessionStorage, so a vault unlocked once keeps messages open after the master has
 * lapsed, and a wallet switch in the same tab cannot read the previous wallet's conversations.
 *
 * A copy is also kept on the device for REMEMBER_MS, sealed to this browser (lib/deviceSeal.js),
 * so a new tab reopens messages without the passphrase. It lapses on its own, goes when messages
 * are locked, and goes when the directory no longer holds the key.
 */

import { ethers } from 'ethers'
import { getPublicClient } from 'wagmi/actions'
import { config } from '@/config/wagmi'
import { sameAddress } from '@/lib/address'
import { sealToDevice, unsealFromDevice } from '@/lib/deviceSeal'
import { KEY_LABELS } from '@/lib/keyDerivationV2.mjs'
import { deriveKeyFromMasterV2, ensureMasterV2, getCachedMasterV2 } from '@/lib/keyVaultV2'
import { fetchDmKey, fetchDmKeys, publishDmKey } from '@/lib/dm/dmApi'
import { cleanPublicKey, isSamePublicKey, keyBindingMessage, publicKeyOf, signPossession, verifyPossession } from '@/lib/dm/dmKeys'

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''
const SLOT = `${prefix}dm_key_`
const slotFor = (address) => `${SLOT}${String(address).toLowerCase()}`
const DEVICE_SLOT = `${prefix}dm_key_device_`
const deviceSlotFor = (address) => `${DEVICE_SLOT}${String(address).toLowerCase()}`

// How long a new tab may reopen messages without the passphrase, counted from the unlock
const REMEMBER_MS = 7 * 24 * 60 * 60 * 1000

// Where Universal Profiles live, and so where a smart account's signature is asked about last
const LUKSO_CHAIN_ID = 42

const codedError = (message, code) => Object.assign(new Error(message), { code })

// --- Tab cache ---

const readSlot = (address) => {
  try {
    return sessionStorage.getItem(slotFor(address))
  } catch {
    return null
  }
}

/**
 * The messages key for a wallet when this tab has already opened messages. Never opens a prompt.
 * A key is only kept once its public half is known to be published, so a kept key is always one
 * people can write to.
 * @returns {string|null} 0x-prefixed private key.
 */
export const getOpenDmKey = (address) => (address && typeof window !== 'undefined' ? readSlot(address) : null)

// --- Device copy ---

const forgetDeviceDmKey = (address) => {
  try {
    localStorage.removeItem(deviceSlotFor(address))
  } catch {
    // Nothing kept to forget
  }
}

const rememberDmKey = async (address, key) => {
  try {
    const sealed = await sealToDevice(key)
    localStorage.setItem(deviceSlotFor(address), JSON.stringify({ sealed, expiresAt: Date.now() + REMEMBER_MS }))
  } catch {
    // No IndexedDB or storage (private mode): messages still open, for this tab only
  }
}

const restoring = new Map()

/**
 * Reopens messages in a new tab from the device copy. Never opens a prompt.
 * @returns {Promise<string|null>} The key, now kept for this tab too, or null when there is none.
 */
export const restoreDmKey = (address) => {
  if (!address || typeof window === 'undefined') return Promise.resolve(null)
  const wallet = String(address).toLowerCase()
  const kept = readSlot(wallet)
  if (kept) return Promise.resolve(kept)
  if (!restoring.has(wallet)) {
    const pending = (async () => {
      try {
        const stored = JSON.parse(localStorage.getItem(deviceSlotFor(wallet)) || 'null')
        if (!stored?.sealed) return null
        if (!(stored.expiresAt > Date.now())) {
          forgetDeviceDmKey(wallet)
          return null
        }
        const key = await unsealFromDevice(stored.sealed)
        sessionStorage.setItem(slotFor(wallet), key)
        return key
      } catch {
        // Sealed by a device key that is gone, or storage blocked: the gate asks as before
        return null
      } finally {
        restoring.delete(wallet)
      }
    })()
    restoring.set(wallet, pending)
  }
  return restoring.get(wallet)
}

/** Locks messages in this tab and on this device, for every wallet. */
export const clearDmKeys = () => {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(SLOT)) sessionStorage.removeItem(key)
  } catch {
    // Nothing kept to clear
  }
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith(DEVICE_SLOT)) localStorage.removeItem(key)
  } catch {
    // Nothing kept to clear
  }
}

// --- Verifying a published key ---

/* An EOA is settled locally. A smart account (a Universal Profile, a Safe) can only answer for
   itself, through ERC-1271, on a chain it is deployed to. */
async function walletSigned(address, message, signature, chainId) {
  try {
    if (sameAddress(ethers.verifyMessage(message, signature), address)) return true
  } catch {
    // Not a recoverable ECDSA signature: a smart account's may be anything
  }
  for (const id of [...new Set([Number(chainId) || null, LUKSO_CHAIN_ID].filter(Boolean))]) {
    try {
      const client = getPublicClient(config, { chainId: id })
      if (client && (await client.verifyMessage({ address, message, signature }))) return true
    } catch {
      // No such chain here, no code at the address, or a dead endpoint: ask the next one
    }
  }
  return false
}

/**
 * Whether a directory record really is this wallet's messages key: the wallet signed for the
 * key, and whoever published it held its private half. Checked by the sender before anything is
 * encrypted to it, so the directory is trusted for availability and nothing more.
 * @returns {Promise<string|null>} The verified public key, or null.
 */
export async function verifiedDmKey(address, record) {
  const publicKey = cleanPublicKey(record?.publicKey)
  if (!publicKey || !sameAddress(record.address, address)) return null
  if (!verifyPossession({ address, publicKey, signature: record.possessionSignature })) return null
  const message = keyBindingMessage({ address, publicKey, issuedAt: record.issuedAt })
  return (await walletSigned(address, message, record.bindingSignature, record.chainId)) ? publicKey : null
}

/** @returns {Promise<string|null>} A wallet's verified messages key, or null when it has none. */
export const lookupDmKey = async (address) => verifiedDmKey(address, await fetchDmKey(address))

/** @returns {Promise<Map<string, string>>} wallet (lowercase) → verified key, for those that have one */
export async function lookupDmKeys(addresses) {
  const records = await fetchDmKeys(addresses)
  const verified = new Map()
  await Promise.all(
    [...records].map(async ([address, record]) => {
      const key = await verifiedDmKey(address, record)
      if (key) verified.set(address, key)
    })
  )
  return verified
}

// --- Unlock ---

/**
 * Opens messages for a wallet: unlocks Key Vault v2 if it has to, derives the messages key, and
 * publishes its public half the first time (one wallet signature, once per key).
 * @param {{address: string, signMessageAsync: Function, chainId?: number}} params
 * @returns {Promise<string>} The messages private key.
 * @throws {Error} The vault's or the wallet's own rejection.
 */
/**
 * Whether the key kept in this tab is still the one the directory holds for the wallet. It may not
 * be: the directory was reset, or the wallet published another key from another device. A kept key
 * that is not published is dropped, so the next unlock publishes it again; nobody could write to it.
 * A directory that cannot be read keeps the key, so a network blip never signs anyone out.
 * @returns {Promise<boolean>}
 */
export async function confirmPublished(address, key) {
  const wallet = String(address).toLowerCase()
  let published
  try {
    published = await fetchDmKey(wallet)
  } catch {
    return true
  }
  if (isSamePublicKey(published?.publicKey, publicKeyOf(key).toLowerCase())) return true
  try {
    sessionStorage.removeItem(slotFor(wallet))
  } catch {
    // Nothing kept to drop
  }
  forgetDeviceDmKey(wallet)
  return false
}

export async function unlockDmKey({ address, signMessageAsync, chainId }) {
  const wallet = String(address).toLowerCase()
  const kept = getOpenDmKey(wallet)
  if (kept) return kept
  // A vault some other feature already opened is used as it is; only a locked one asks
  const master = getCachedMasterV2() ?? (await ensureMasterV2({ reason: 'Open your messages' }))
  const key = deriveKeyFromMasterV2(master, KEY_LABELS.dm)

  const publicKey = publicKeyOf(key).toLowerCase()
  const published = await fetchDmKey(wallet)
  if (!isSamePublicKey(published?.publicKey, publicKey)) {
    const issuedAt = Date.now()
    const bindingSignature = await signMessageAsync({ message: keyBindingMessage({ address: wallet, publicKey, issuedAt }) })
    await publishDmKey({
      address: wallet,
      publicKey,
      issuedAt,
      chainId: chainId ?? null,
      bindingSignature,
      possessionSignature: signPossession(key, { address: wallet, publicKey }),
    })
  }

  try {
    sessionStorage.setItem(slotFor(wallet), key)
  } catch {
    throw codedError('This browser is blocking storage, so messages cannot stay open', 'STORAGE_BLOCKED')
  }
  await rememberDmKey(wallet, key)
  return key
}
