'use client'

/**
 * @file lib/islandClient.js
 * @description The browser's side of Hup Island's offchain shop and plot saves:
 *   buyIsland     price plots or decor (quote), pay the treasury in one transfer, confirm it
 *   saveLayout    sign a plot's layout and name with the owner's wallet and save it
 * A payment that goes through but isn't confirmed yet (closed tab, slow RPC) is remembered in this
 * browser and confirmed on the next visit, so nobody pays without getting what they bought.
 */

import { sendTransaction, signMessage, switchChain, waitForTransactionReceipt } from 'wagmi/actions'
import { normalizeAddress } from '@/lib/address'
import { islandLayoutMessage, normalizePlotName, normalizeSound } from '@/lib/islandLayout'

const PENDING_KEY = 'hup:island-orders'
const CONFIRM_ATTEMPTS = 4
const CONFIRM_RETRY_MS = 3000

const readPending = () => {
  try {
    const list = JSON.parse(localStorage.getItem(PENDING_KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

const writePending = (list) => {
  try {
    if (list.length) localStorage.setItem(PENDING_KEY, JSON.stringify(list))
    else localStorage.removeItem(PENDING_KEY)
  } catch {
    // Private windows may refuse storage; the purchase itself still goes through
  }
}

export const postJson = async (url, body) => {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const result = await response.json().catch(() => null)
  return { ok: Boolean(result?.success), status: response.status, data: result?.data, error: result?.error }
}

/** Confirms a paid order, retrying while the transfer may still be settling. */
const confirm = async (order) => {
  let last = null
  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt += 1) {
    last = await postJson('/api/v1/islands/confirm', order)
    if (last.ok) return { ok: true, data: last.data }
    if (last.status !== 404 && last.status < 500) return { ok: false, error: last.error }
    await new Promise((resolve) => setTimeout(resolve, CONFIRM_RETRY_MS))
  }
  return { ok: false, retry: true, error: last?.error }
}

/** Confirms any purchase an earlier visit paid for but never saw through. Returns how many landed. */
export async function confirmPendingIslandOrders() {
  const pending = readPending()
  if (!pending.length) return 0
  const left = []
  let landed = 0
  for (const order of pending) {
    const result = await confirm(order).catch(() => ({ retry: true }))
    if (result.ok) landed += 1
    else if (result.retry) left.push(order)
  }
  writePending(left)
  return landed
}

/**
 * Buys islands or a shovel pack: quote, one transfer, confirm.
 * @param {{ config: object, address: string, walletChainId?: number, chainId: number, kind: 'plot'|'shovels', items: string[], onStep?: (label: string) => void }} params
 * @returns {Promise<{ kind: string, items: string[], inventory: object } | null>} null when paid but
 *   not confirmed yet (it will be on a later visit)
 */
export async function buyIsland({ config, address, walletChainId, chainId, kind, items, onStep = () => {} }) {
  onStep('Pricing…')
  const quote = await postJson('/api/v1/islands/quote', { buyer: normalizeAddress(address), kind, items, chainId })
  if (!quote.ok) throw new Error(quote.error || 'Could not price that')
  const { orderId, to, amountWei, chainId: payChainId } = quote.data

  onStep('Confirm in wallet…')
  if (walletChainId !== payChainId) await switchChain(config, { chainId: payChainId })
  const txHash = await sendTransaction(config, { account: address, to, value: BigInt(amountWei), chainId: payChainId })

  // Paid from here on: remember the order before anything else can fail
  const order = { orderId, txHash }
  writePending([...readPending(), order])
  onStep('Confirming…')
  await waitForTransactionReceipt(config, { chainId: payChainId, hash: txHash })
  const result = await confirm(order)
  if (result.retry) return null
  writePending(readPending().filter((entry) => entry.orderId !== orderId))
  if (!result.ok) throw new Error(result.error || 'Could not confirm that purchase')
  return result.data
}

/**
 * Signs and saves a plot's layout and name.
 * @param {{ config: object, address: string, chainId?: number, plot: number, objects: object[], name: string }} params
 */
export async function saveLayout({ config, address, chainId, plot, objects, name, sound }) {
  const signedAt = Math.floor(Date.now() / 1000)
  const cleanName = normalizePlotName(name)
  // The server normalises the same way; signing the tidy list keeps the digest identical
  const tidy = objects.map(({ item, x, z, rotation = 0, scale = 1 }) => ({
    item,
    x: Math.round(x * 1000) / 1000,
    z: Math.round(z * 1000) / 1000,
    rotation: Math.round(((((rotation % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * 1000)) / 1000,
    scale: Math.min(2, Math.max(0.5, Math.round(scale * 100) / 100)),
  }))
  // undefined keeps the saved sound (an agent's layout), '' clears it
  const cleanSound = normalizeSound(sound)
  const message = islandLayoutMessage({ address, plot, objects: tidy, name: cleanName, sound: cleanSound, signedAt })
  const signature = await signMessage(config, { account: address, message })
  const saved = await postJson('/api/v1/islands/layout', { address, plot, objects: tidy, name: cleanName, sound: cleanSound, signedAt, signature, chainId })
  if (!saved.ok) throw new Error(saved.error || 'Could not save your island')
  return saved.data
}

/** Whether an error is the person declining in their wallet. */
export const declined = (error) => /reject|denied|cancel/i.test(`${error?.shortMessage || ''} ${error?.message || ''}`)
