/**
 * @file lib/dm/dmIdentity.js
 * @description The messages key in the browser: derived from Key Vault v2 under its own label,
 * so the same wallet and passphrase bring back the same conversations on any device.
 *
 * Where an opened key is kept, for this tab and for later ones, is lib/dm/dmKeyStore.js. A key is
 * only kept once its public half is known to be published, so a kept key is always one people can
 * write to.
 */

import { ethers } from 'ethers'
import { getPublicClient } from 'wagmi/actions'
import { config } from '@/config/wagmi'
import { sameAddress } from '@/lib/address'
import { KEY_LABELS } from '@/lib/keyDerivationV2.mjs'
import { adoptMasterV2, clearMasterV2, deriveKeyFromMasterV2, ensureMasterV2, forgetDeviceCheck, hasDeviceCheck } from '@/lib/keyVaultV2'
import { fetchDmKey, fetchDmKeys, publishDmKey } from '@/lib/dm/dmApi'
import { keepDmKey, lastDmPublicKey, lockDmKey, readDmKey } from '@/lib/dm/dmKeyStore'
import { cleanPublicKey, isSamePublicKey, keyBindingMessage, publicKeyOf, signPossession, verifyPossession } from '@/lib/dm/dmKeys'

// Where Universal Profiles live, and so where a smart account's signature is asked about last
const LUKSO_CHAIN_ID = 42

const codedError = (message, code) => Object.assign(new Error(message), { code })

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

/**
 * The messages keys that are news to this wallet: a stranger's, and that of a contact who started
 * over since they were saved. Only those are verified, so people whose key is the one on record cost
 * no more than the read.
 * @param {Array<{address: string, keys: string[]}>} people Lowercase wallets, with the keys on record.
 * @returns {Promise<Map<string, string>>} wallet → verified key
 */
export async function lookupNewKeys(people) {
  const records = await fetchDmKeys(people.map((person) => person.address))
  const verified = new Map()
  await Promise.all(
    people.map(async ({ address, keys }) => {
      const record = records.get(address)
      if (!record || keys.includes(cleanPublicKey(record.publicKey))) return
      const key = await verifiedDmKey(address, record)
      if (key) verified.set(address, key)
    })
  )
  return verified
}

// --- Unlock and lock ---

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
  lockDmKey(wallet)
  return false
}

/**
 * Opens messages for a wallet: unlocks Key Vault v2 if it has to, derives the messages key, and
 * publishes its public half the first time (one wallet signature, once per key).
 *
 * Another password makes another key, and publishing that one would leave an empty inbox where the
 * conversations were. So once a wallet has messages the published key is what a password is held
 * against, not what this browser remembers of the vault: that may be nothing yet, or the password of
 * something else that was made here.
 * @param {{address: string, signMessageAsync: Function, chainId?: number, startOver?: boolean}} params
 *   `startOver` takes a new password and publishes its key instead: the owner has given up on the old one.
 * @returns {Promise<string>} The messages private key.
 * @throws {Error} The vault's or the wallet's own rejection, or code PASSWORD_FORGOTTEN when the
 *   owner said so in the dialog.
 */
export async function unlockDmKey({ address, signMessageAsync, chainId, startOver = false }) {
  const wallet = String(address).toLowerCase()
  const kept = readDmKey(wallet)
  if (kept) return kept
  const published = await fetchDmKey(wallet)
  const keyFrom = (master) => deriveKeyFromMasterV2(master, KEY_LABELS.dm)
  const isPublished = (key) => isSamePublicKey(published?.publicKey, publicKeyOf(key).toLowerCase())
  const isReturning = Boolean(published) && !startOver

  // Started over on another device since messages were last open here: the password this browser
  // knows is the one that was given up, and would refuse the new one everywhere else too
  const last = lastDmPublicKey(wallet)
  if (isReturning && last && !isSamePublicKey(published.publicKey, last)) forgetDeviceCheck(wallet)

  // One password for the whole vault, so somebody new to messages may have it from something else
  const whichOne = isReturning
    ? 'Use the password you chose when you set up messages. '
    : !startOver && hasDeviceCheck(wallet)
      ? 'Use the password you already have for agents or the in-app wallet. '
      : ''
  // A vault some other feature already opened is used as it is, if it opens messages
  const master = await ensureMasterV2({
    reason: isReturning ? 'Opening your messages' : 'Setting up messages',
    note: `${whichOne}Messages then stay open on this browser until you lock them.`,
    ifLost: 'If you lose it, only a recovery code can open your messages.',
    opens: isReturning ? (candidate) => isPublished(keyFrom(candidate)) : undefined,
    isNew: startOver,
    canForget: !startOver,
    signsAfter: isReturning ? 0 : 1,
  })
  const key = keyFrom(master)

  if (!isPublished(key)) {
    const publicKey = publicKeyOf(key).toLowerCase()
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
  if (startOver) await adoptMasterV2(wallet, master)

  if (!(await keepDmKey(wallet, key))) throw codedError('This browser is blocking storage, so messages cannot stay open', 'STORAGE_BLOCKED')
  return key
}

/**
 * The reader's own lock. Messages close in every tab of this browser, and the vault this tab still
 * holds open closes with them: left open, it would unlock them again without the password.
 */
export const lockMessages = (address) => {
  clearMasterV2()
  lockDmKey(address)
}
