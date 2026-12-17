'use client'

/**
 * @file lib/islandClient.js
 * @description The browser's side of Hup Island's offchain shop and island saves:
 *   buyIsland     price islands, dig packs or shovels (quote), pay the treasury in one transfer, confirm it
 *   saveLayout    sign an island's layout, name and sound with the owner's wallet and save it
 *   signMarketAction  sign and send one island market action (list, offer, accept…)
 *   payIslandTrade    buy an island from another player through the market contract on LUKSO
 * Both act for the account the wallet has connected right now (never an address remembered from
 * earlier), the way the rest of the app does: a wallet refuses to act for any other account
 * ("the requested account has not been authorized"), say after switching profiles.
 * A payment that goes through but isn't confirmed yet (closed tab, slow RPC) is remembered in this
 * browser and confirmed on the next visit, so nobody pays without getting what they bought.
 */

import { getAccount, sendTransaction, signMessage, switchChain, waitForTransactionReceipt, writeContract } from 'wagmi/actions'
import { normalizeAddress, sameAddress } from '@/lib/address'
import { islandLayoutMessage, normalizePlotName, normalizeSound } from '@/lib/islandLayout'
import { islandMarketMessage } from '@/lib/islandMarketMessage'
import { describeWalletError, isUnauthorizedAccount } from '@/lib/walletErrors'

const PENDING_KEY = 'hup:island-orders'

/**
 * The account the wallet has connected right now. When the page expected another one (it switched
 * profiles, or a card was drafted for a different wallet), say so plainly instead of letting the
 * wallet refuse.
 */
function connectedAccount(config, expected) {
  const account = getAccount(config).address
  if (!account) throw new Error('Connect your wallet first')
  if (expected && !sameAddress(account, expected)) throw new Error('Your wallet is connected to a different account. Switch back to it, or reload the page.')
  return account
}
const CONFIRM_ATTEMPTS = 4
const CONFIRM_RETRY_MS = 3000
const CHAIN_SETTLE_MS = 6000
const CHAIN_POLL_MS = 200
const RECONNECT_WAIT_MS = 1500

/**
 * Puts the wallet on the paying chain and waits until it really reports it. The chain the caller
 * saw may be stale, so the connector is asked now; and a wallet that resolves the switch before its
 * provider has settled would otherwise get the payment request mid-reconnect.
 */
async function ensureChain(config, chainId, hint) {
  const current = getAccount(config).chainId ?? hint
  if (current === chainId) return
  await switchChain(config, { chainId })
  const deadline = Date.now() + CHAIN_SETTLE_MS
  while (getAccount(config).chainId !== chainId && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, CHAIN_POLL_MS))
  }
}

/** Whether a send failed because the wallet's connection to the page dropped, not because of the person. */
const DROPPED_PATTERN = /reset|disconnect|connection (was )?(lost|closed)|not connected|no provider|stream/i
const droppedConnection = (error) => {
  if (declined(error)) return false
  let link = error
  for (let depth = 0; link && depth < 8; depth += 1) {
    if (link.code === 4900 || link.code === 4901 || link.name === 'ProviderDisconnectedError' || link.name === 'ChainDisconnectedError') return true
    if (DROPPED_PATTERN.test(`${link.shortMessage || ''} ${link.details || ''} ${link.message || ''}`)) return true
    link = link.cause
  }
  return false
}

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

/**
 * A purchase step (the `onStep` labels below) in a word or two, for a button too small for the
 * whole of it: "Confirm in wallet…" becomes "In wallet". Anything else comes back as it was.
 */
const SHORT_STEPS = { 'Confirm in wallet…': 'In wallet', 'Confirming…': 'Confirming', 'Pricing…': 'Pricing', 'Getting ready…': 'Getting ready' }
export const shortStep = (step) => SHORT_STEPS[step] ?? step

export const postJson = async (url, body) => {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const result = await response.json().catch(() => null)
  return { ok: Boolean(result?.success), status: response.status, data: result?.data, error: result?.error }
}

/**
 * Confirms a paid order, retrying while the transfer may still be settling. Island market
 * purchases carry their own confirm `url`; shop orders go to the shop's.
 */
const confirm = async ({ url = '/api/v1/islands/confirm', ...order }) => {
  let last = null
  for (let attempt = 0; attempt < CONFIRM_ATTEMPTS; attempt += 1) {
    last = await postJson(url, order)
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
 * Buys islands, a dig pack, Closet items and the rest: quote, one transfer, confirm. Closet items
 * (kind 'wear') and pets (kind 'pet') can be a gift: `gift.to` is the wallet they're for,
 * `gift.note` a line for them. A pet's `name` is what it'll be called.
 * @param {{ config: object, address: string, walletChainId?: number, chainId: number, kind: 'plot'|'shovels'|'bait'|'upgrade'|'level'|'tv'|'ad'|'wear'|'drink'|'pet'|'petfood', items: string[], gift?: { to: string, note?: string }, name?: string, onStep?: (label: string) => void }} params
 * @returns {Promise<{ kind: string, items: string[], inventory: object } | null>} null when paid but
 *   not confirmed yet (it will be on a later visit)
 */
export async function buyIsland({ config, address, walletChainId, chainId, kind, items, gift = null, name, onStep = () => {} }) {
  // The buyer is whoever the wallet has connected now: the transfer comes from them
  const buyer = connectedAccount(config, address)
  onStep('Pricing…')
  const giftFields = gift ? { giftTo: normalizeAddress(gift.to), giftNote: gift.note || undefined } : {}
  const quote = await postJson('/api/v1/islands/quote', { buyer: normalizeAddress(buyer), kind, items, chainId, ...giftFields, ...(name ? { name } : {}) })
  if (!quote.ok) throw new Error(quote.error || 'Could not price that')
  const { orderId, to, amountWei, chainId: payChainId } = quote.data

  onStep('Confirm in wallet…')
  let txHash
  try {
    await ensureChain(config, payChainId, walletChainId)
    const send = () => sendTransaction(config, { to, value: BigInt(amountWei), chainId: payChainId })
    try {
      txHash = await send()
    } catch (error) {
      // Mobile wallet browsers drop the page's provider connection while they switch networks, so
      // the payment request dies with it. Give the wallet a moment to come back, then ask once more
      if (!droppedConnection(error)) throw error
      await new Promise((resolve) => setTimeout(resolve, RECONNECT_WAIT_MS))
      connectedAccount(config, buyer)
      await ensureChain(config, payChainId)
      txHash = await send()
    }
  } catch (error) {
    // Nothing was sent (declined, or the wallet failed): let the order's hold go, so the island is
    // free again for anyone, this buyer included, instead of held for 15 minutes
    postJson('/api/v1/islands/quote/release', { orderId, buyer: normalizeAddress(buyer) }).catch(() => {})
    throw error
  }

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
  const tidy = objects.map(({ item, x, z, rotation = 0, scale = 1, nft }) => ({
    item,
    x: Math.round(x * 1000) / 1000,
    z: Math.round(z * 1000) / 1000,
    rotation: Math.round(((((rotation % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) * 1000)) / 1000,
    scale: Math.min(2, Math.max(0.5, Math.round(scale * 100) / 100)),
    // A frame's NFT, without the world's `held` mark: only what the signature covers
    ...(nft ? { nft: { collection: String(nft.collection).toLowerCase(), tokenId: String(nft.tokenId).toLowerCase() } } : {}),
  }))
  // undefined keeps the saved sound (an agent's layout), '' clears it
  const cleanSound = normalizeSound(sound)
  // The owner signs with the account their wallet has connected, which must be the island's owner
  const signer = connectedAccount(config, address)
  const message = islandLayoutMessage({ address: signer, plot, objects: tidy, name: cleanName, sound: cleanSound, signedAt })
  const signature = await signMessage(config, { message })
  const saved = await postJson('/api/v1/islands/layout', { address: signer, plot, objects: tidy, name: cleanName, sound: cleanSound, signedAt, signature, chainId })
  if (!saved.ok) throw new Error(saved.error || 'Could not save your island')
  return saved.data
}

// --- Island market ---

// Prices are in LYX: island trades are paid on LUKSO
const MARKET_CHAIN_ID = 42
const MARKET_CONFIRM_URL = '/api/v1/islands/market/confirm'
const MARKET_PAY_ABI = [
  {
    type: 'function',
    name: 'pay',
    stateMutability: 'payable',
    inputs: [
      { name: 'orderId', type: 'bytes32' },
      { name: 'seller', type: 'address' },
    ],
    outputs: [],
  },
]

/**
 * Signs one island market action with the connected wallet and sends it.
 * @param {{ config: object, address: string, chainId?: number, action: string, plot?: number, priceWei?: string, offer?: number }} params
 */
export async function signMarketAction({ config, address, chainId, action, plot, priceWei, to, offer }) {
  const signer = normalizeAddress(connectedAccount(config, address))
  const signedAt = Math.floor(Date.now() / 1000)
  // The server signs over the lowercased wallet, so the text must match it exactly
  const recipient = to ? normalizeAddress(to) : undefined
  const message = islandMarketMessage({ action, address: signer, signedAt, plot, priceWei, to: recipient, offer })
  const signature = await signMessage(config, { message })
  const result = await postJson('/api/v1/islands/market', { action, address: signer, signedAt, signature, chainId, plot, priceWei, to: recipient, offer })
  if (!result.ok) throw new Error(result.error || 'Could not do that')
  return result.data
}

/**
 * Buys an island from another player: a listed one (`plot`) or the buyer's accepted offer
 * (`offer`). Quote, pay through the market contract on LUKSO (the seller and Hup's fee in one
 * transaction), confirm. A payment sent but not confirmed yet is remembered and confirmed later.
 * @returns {Promise<{ plot: number, owner: string } | null>} null when paid but not confirmed yet
 */
export async function payIslandTrade({ config, address, walletChainId, plot, offer, onStep = () => {} }) {
  const buyer = normalizeAddress(connectedAccount(config, address))
  onStep('Getting ready…')
  const quote = await postJson('/api/v1/islands/market/quote', offer ? { buyer, offer } : { buyer, plot })
  if (!quote.ok) throw new Error(quote.error || 'Could not price that island')
  const { orderId, market, seller, priceWei } = quote.data

  onStep('Confirm in wallet…')
  let txHash
  try {
    await ensureChain(config, MARKET_CHAIN_ID, walletChainId)
    txHash = await writeContract(config, { address: market, abi: MARKET_PAY_ABI, functionName: 'pay', args: [orderId, seller], value: BigInt(priceWei), chainId: MARKET_CHAIN_ID })
  } catch (error) {
    // Nothing was paid: a listing's hold goes at once (an accepted offer keeps its day to pay)
    if (!offer) postJson('/api/v1/islands/market/release', { orderId, buyer }).catch(() => {})
    throw error
  }

  const order = { url: MARKET_CONFIRM_URL, orderId, txHash }
  writePending([...readPending(), order])
  onStep('Confirming…')
  await waitForTransactionReceipt(config, { chainId: MARKET_CHAIN_ID, hash: txHash })
  const result = await confirm(order)
  if (result.retry) return null
  writePending(readPending().filter((entry) => entry.orderId !== orderId))
  if (!result.ok) throw new Error(result.error || 'Could not confirm that purchase')
  return result.data
}

/** Whether an error is the person declining in their wallet. */
export const declined = (error) => /reject|denied|cancel/i.test(`${error?.shortMessage || ''} ${error?.message || ''}`)

/**
 * What to tell the user when an island action fails: a wallet that won’t sign for this account
 * (locked, or switched to another account or profile) gets the plain explanation; anything else
 * (the server’s own messages, like being out of digs) shows as it is.
 */
export const islandError = (error) => {
  if (isUnauthorizedAccount(error)) return describeWalletError(error)
  if (droppedConnection(error)) return 'Your wallet dropped its connection while switching networks. Switch it to the paying network yourself, reload the page and try again.'
  return error?.shortMessage || error?.message || 'Something went wrong'
}
