/**
 * @file lib/stocks/fees.js
 * @description Hup's stock trading fee, read from each chain's HupStockRouter. Server-only.
 *
 * The router is the one place the fee is set: its owner changes the rate and the recipient from
 * /admin (Stocks), with setFee. Direct trades pay it onchain; KyberSwap trades are charged the same
 * rate and pay the same recipient, so the two routes always cost the trader alike. Read every two
 * minutes, so a change on /admin reaches quotes within that. Should a read fail, the last good one
 * is kept, then config/stocks.js's defaults.
 */

import { getAddress, parseAbi } from 'viem'
import { getServerPublicClient } from '@/lib/serverPublicClient'
import { STOCK_ISSUERS, STOCK_TRADE_FEE } from '@/config/stocks'

const CACHE_TTL_MS = 2 * 60_000
const routerAbi = parseAbi(['function feeBps() view returns (uint16)', 'function feeRecipient() view returns (address)', 'function owner() view returns (address)'])

const cache = new Map()

/**
 * One chain's fee: the rate in bps, who receives it, and who may change it.
 * @returns {Promise<{chainId: number, router: string|null, bps: number, recipient: string, owner: string|null, live: boolean}>}
 */
export const readRouterFee = async (chainId) => {
  const issuer = Object.values(STOCK_ISSUERS).find((item) => item.chainId === Number(chainId))
  const fallback = { chainId: Number(chainId), router: issuer?.router?.address || null, bps: STOCK_TRADE_FEE.bps, recipient: STOCK_TRADE_FEE.recipient, owner: null, live: false }
  if (!issuer?.router?.address) return fallback

  const cached = cache.get(issuer.chainId)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.value

  const client = getServerPublicClient(issuer.chainId)
  if (!client) return cached?.value ?? fallback
  try {
    const address = getAddress(issuer.router.address)
    const [bps, recipient, owner] = await Promise.all(['feeBps', 'feeRecipient', 'owner'].map((functionName) => client.readContract({ address, abi: routerAbi, functionName })))
    const value = { chainId: issuer.chainId, router: address, bps: Number(bps), recipient: getAddress(recipient), owner: getAddress(owner), live: true }
    cache.set(issuer.chainId, { at: Date.now(), value })
    return value
  } catch (error) {
    console.error('[stocks] router fee read failed:', issuer.chainId, error?.shortMessage || error?.message)
    return cached?.value ?? fallback
  }
}

/** Every issuer's chain fee, keyed by chain id. */
export const readRouterFees = async () => {
  const fees = await Promise.all(Object.values(STOCK_ISSUERS).map((issuer) => readRouterFee(issuer.chainId)))
  return Object.fromEntries(fees.map((fee) => [fee.chainId, fee]))
}

/** Drops the cached reading, so the next quote reads the chain (after an admin change). */
export const forgetRouterFees = () => cache.clear()
