/**
 * @file lib/agentKeys.js
 * @description Where a Universal Profile agent's key lives: this browser, and nowhere else.
 *
 * Such a key is an LSP6 controller of the owner's profile, allowed one call (lib/lsp6.js), so it is
 * kept without a passphrase or a wallet signature — what it can do is bounded on the profile
 * itself, and the owner can see, fund and revoke it in their Universal Profile extension. Losing it
 * (another device, cleared site data) loses nothing but the LYX left on it: the agent is restored
 * by making a new key and swapping it in on the profile (agentWallet restoreControllerAgent).
 *
 * At rest it is sealed to this browser (lib/deviceSeal.js), so the ciphertext in localStorage is
 * worthless anywhere else.
 *
 * Stored per owner and key address, so two profiles on one browser never share a key.
 */

import { ethers } from 'ethers'
import { sealToDevice as seal, unsealFromDevice as unseal } from './deviceSeal'

const prefix = process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''
const storageKey = (owner, key) => `${prefix}agent_controller_key_${String(owner).toLowerCase()}_${String(key).toLowerCase()}`

// --- Keys ---

/**
 * The agent key's wallet if this browser holds it, otherwise null — including when the browser's
 * device key is gone (site data partly cleared), which leaves a blob nothing can open.
 */
export const readAgentKey = async (owner, key) => {
  if (typeof window === 'undefined' || !owner || !key) return null
  const slot = storageKey(owner, key)
  try {
    const stored = localStorage.getItem(slot)
    if (!stored) return null

    // Saved before keys were sealed: sealed now, on first read
    const isPlain = stored.startsWith('0x')
    const wallet = new ethers.Wallet(isPlain ? stored : await unseal(stored))
    if (wallet.address.toLowerCase() !== String(key).toLowerCase()) return null
    if (isPlain) localStorage.setItem(slot, await seal(wallet.privateKey))
    return wallet
  } catch {
    return null
  }
}

export const hasAgentKey = async (owner, key) => Boolean(await readAgentKey(owner, key))

/** A fresh key, sealed and saved before anything is registered or granted, so a later step can always be retried. */
export const createAgentKey = async (owner) => {
  const wallet = ethers.Wallet.createRandom()
  localStorage.setItem(storageKey(owner, wallet.address), await seal(wallet.privateKey))
  return new ethers.Wallet(wallet.privateKey)
}

/** A pasted private key as a wallet, with or without its 0x. Nothing is saved. */
export const parseAgentKey = (privateKey) => {
  try {
    const trimmed = String(privateKey ?? '').trim()
    return new ethers.Wallet(trimmed.startsWith('0x') ? trimmed : `0x${trimmed}`)
  } catch {
    throw new Error('That is not a valid private key')
  }
}

/** Seals and saves a key the owner brought, for an agent made from an existing controller. */
export const saveAgentKey = async (owner, wallet) => {
  localStorage.setItem(storageKey(owner, wallet.address), await seal(wallet.privateKey))
  return new ethers.Wallet(wallet.privateKey)
}

/**
 * Puts an exported key back on this browser — the way to bring an agent to a new device with the
 * same key, and the LYX on it, instead of swapping in a new one. Only the agent's current key is
 * accepted: anything else would leave the browser holding a key the profile does not know.
 * @returns {Promise<import('ethers').Wallet>}
 */
export const importAgentKey = async (owner, expected, privateKey) => {
  const wallet = parseAgentKey(privateKey)
  if (wallet.address.toLowerCase() !== String(expected).toLowerCase()) {
    throw new Error(`That key belongs to ${wallet.address}, not to this agent’s key ${expected}`)
  }
  localStorage.setItem(storageKey(owner, wallet.address), await seal(wallet.privateKey))
  return wallet
}

export const forgetAgentKey = (owner, key) => {
  try {
    localStorage.removeItem(storageKey(owner, key))
  } catch {
    // Nothing stored to forget
  }
}
