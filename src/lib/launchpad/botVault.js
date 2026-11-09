'use client'

/**
 * @file lib/launchpad/botVault.js
 * @description The arbitrage bot's wallet, kept in this browser only. A key is made here or
 * imported, then encrypted with the user's password (PBKDF2-SHA256, 310,000 rounds, into an
 * AES-GCM key) before anything is stored. Only the ciphertext, its salt and iv, and the public
 * address are kept; the plain key exists in memory while the vault is unlocked and is never sent
 * anywhere. Losing the password loses the key, so the page has the user back it up.
 */

import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'

const STORE_KEY = 'hup:coins-bot-vault'
const ROUNDS = 310_000
const MIN_PASSWORD = 8

const toBase64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0))

async function deriveKey(password, salt) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: ROUNDS, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
}

/** The stored vault's public part, or null when this browser has none. */
export function readVault() {
  try {
    const raw = window.localStorage.getItem(STORE_KEY)
    const vault = raw ? JSON.parse(raw) : null
    return vault?.address && vault?.ciphertext ? vault : null
  } catch {
    return null
  }
}

/** A key as the user pasted it, checked: 0x and 64 hex digits. */
export function parsePrivateKey(raw) {
  const value = String(raw ?? '').trim()
  const key = value.startsWith('0x') ? value : `0x${value}`
  if (!/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error('A private key is 64 hex characters, with or without 0x')
  return key
}

/**
 * Encrypts a key under a password and stores it, replacing any vault this browser had.
 * @param {string} privateKey 0x-prefixed
 * @returns {Promise<{address: string}>}
 */
export async function saveVault(privateKey, password) {
  if (String(password ?? '').length < MIN_PASSWORD) throw new Error(`Use a password of at least ${MIN_PASSWORD} characters`)
  const account = privateKeyToAccount(privateKey)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt)
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(privateKey))
  const vault = { version: 1, address: account.address, salt: toBase64(salt), iv: toBase64(iv), ciphertext: toBase64(ciphertext), createdAt: Date.now() }
  window.localStorage.setItem(STORE_KEY, JSON.stringify(vault))
  return { address: account.address }
}

/** A fresh key, for "Create a wallet". The caller encrypts it with saveVault. */
export const createPrivateKey = () => generatePrivateKey()

/**
 * Decrypts the stored key. A wrong password fails the AES-GCM check and throws.
 * @returns {Promise<{privateKey: string, address: string}>}
 */
export async function unlockVault(password) {
  const vault = readVault()
  if (!vault) throw new Error('No bot wallet in this browser')
  try {
    const key = await deriveKey(password, fromBase64(vault.salt))
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(vault.iv) }, key, fromBase64(vault.ciphertext))
    const privateKey = new TextDecoder().decode(plain)
    if (privateKeyToAccount(privateKey).address !== vault.address) throw new Error('mismatch')
    return { privateKey, address: vault.address }
  } catch {
    throw new Error('That password does not open this wallet')
  }
}

/** Removes the wallet from this browser. Its funds stay onchain, reachable only with the key. */
export function forgetVault() {
  try {
    window.localStorage.removeItem(STORE_KEY)
  } catch {
    /* storage blocked */
  }
}
