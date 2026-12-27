'use client'

/**
 * @file lib/coinOrders.js
 * @description The browser's side of buying something from Hup without a contract: the wallet sends
 * what the server quoted in one transfer of a network's own coin, then the server finds that
 * transfer onchain (lib/onchainPayment.js) and hands over what it paid for. A payment the server
 * can't see yet, because the tab was closed or a node is behind, stays in this browser and is
 * confirmed on the next visit, so nobody pays without getting what they bought.
 */

import { getConnection, sendTransaction, switchChain, waitForTransactionReceipt } from 'wagmi/actions'
import { sameAddress } from '@/lib/address'

// The server reads through its own node, which can trail the wallet's by a few blocks
const CONFIRM_ATTEMPTS = 6
const CONFIRM_RETRY_MS = 2500
const CHAIN_SETTLE_MS = 6000
const CHAIN_POLL_MS = 200

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Puts the wallet on a network and waits until it reports it: some answer the switch too early. */
const ensureChain = async (config, chainId) => {
  if (getConnection(config).chainId === chainId) return
  await switchChain(config, { chainId })
  const deadline = Date.now() + CHAIN_SETTLE_MS
  while (getConnection(config).chainId !== chainId && Date.now() < deadline) await wait(CHAIN_POLL_MS)
}

/**
 * Sends a network's own coin out of the connected wallet, once it is on that network.
 * @param {object} config wagmi's config.
 * @param {{ wallet: string, to: string, chainId: number, value: bigint }} payment `wallet` is the account it is
 *   meant to come from.
 * @returns {Promise<string>} The hash of the transaction.
 */
export const sendCoin = async (config, { wallet, to, chainId, value }) => {
  await ensureChain(config, chainId)
  const { address } = getConnection(config)
  if (!sameAddress(address, wallet)) throw new Error('Your wallet switched to another account. Switch back and try again.')
  return sendTransaction(config, { account: address, to, value, chainId })
}

/**
 * @param {object} shop
 * @param {string} shop.storageKey Where this browser keeps payments that aren't confirmed yet.
 * @param {string} shop.confirmUrl Takes `{ orderId, txHash }`. A 404 or a 5xx from it means "ask
 *   again"; any other refusal is final.
 */
export const createCoinOrders = ({ storageKey, confirmUrl }) => {
  const read = () => {
    try {
      const list = JSON.parse(localStorage.getItem(storageKey) || '[]')
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }

  const write = (list) => {
    try {
      if (list.length) localStorage.setItem(storageKey, JSON.stringify(list))
      else localStorage.removeItem(storageKey)
    } catch {
      // A private window may refuse: this payment still confirms now, it just can't be picked up later
    }
  }

  const forget = (order) => write(read().filter(({ orderId }) => orderId !== order.orderId))
  const remember = (order) => write([...read().filter(({ orderId }) => orderId !== order.orderId), order])

  /** `{ data }` once the server found the transfer, `{ error }` if it never will, `{}` if not yet. */
  const confirm = async (order, attempts) => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (attempt) await wait(CONFIRM_RETRY_MS)
      const response = await fetch(confirmUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(order) }).catch(() => null)
      if (!response || response.status === 404 || response.status >= 500) continue

      const result = await response.json().catch(() => null)
      forget(order)
      return result?.success ? { data: result.data } : { error: result?.error || 'Hup couldn’t confirm that payment.' }
    }
    return {}
  }

  let isResuming = false

  return {
    /**
     * Pays a quote and waits until the server has confirmed it.
     * @param {object} config wagmi's config.
     * @param {object} order
     * @param {string} order.wallet The account the quote was made for.
     * @param {{orderId: string, to: string, chainId: number, amountWei: string}} order.quote
     * @param {() => void} [order.onSent] The money is on its way: nothing is left to do in the wallet.
     * @returns {Promise<object|null>} The server's answer, or null when the payment went out but
     *   can't be seen yet. `resume` finishes that one later.
     */
    pay: async (config, { wallet, quote, onSent }) => {
      const txHash = await sendCoin(config, { wallet, to: quote.to, chainId: quote.chainId, value: BigInt(quote.amountWei) })

      // Paid from here on, so it is written down before anything else can go wrong
      const order = { orderId: quote.orderId, txHash }
      remember(order)
      onSent?.()

      // Whether this node saw it doesn't matter, the server decides that. But a transfer sped up in
      // the wallet lands under another hash, and only that one will ever be found.
      const receipt = await waitForTransactionReceipt(config, { chainId: quote.chainId, hash: txHash }).catch(() => null)
      if (receipt && receipt.transactionHash !== txHash) {
        order.txHash = receipt.transactionHash
        remember(order)
      }

      const { data, error } = await confirm(order, CONFIRM_ATTEMPTS)
      if (error) throw new Error(error)
      return data ?? null
    },

    /**
     * Confirms what an earlier visit paid for.
     * @returns {Promise<{data?: object, error?: string}[]>} One for each payment that is settled now.
     */
    resume: async () => {
      if (isResuming) return []
      isResuming = true
      try {
        const results = await Promise.all(read().map((order) => confirm(order, 1)))
        return results.filter(({ data, error }) => data || error)
      } finally {
        isResuming = false
      }
    },
  }
}
