/**
 * @file lib/skills/swap/kyber.js
 * @description KyberSwap as a Smart Swap source: a route, then (for a wallet) the built
 * transaction. Hup's fee rides in the route as a share of the input, so what Kyber reports as the
 * output is what reaches the trader. Server-only.
 */

import { getAddress } from 'viem'

const KYBER = 'https://aggregator-api.kyberswap.com'
const FETCH_TIMEOUT_MS = 4000
const DEADLINE_SECONDS = 20 * 60
// Kyber refuses some chains (Monad, checked 2026-11-17) to callers that don't name themselves
const HEADERS = { 'x-client-id': 'hup', Accept: 'application/json' }

/** chainId → Kyber's chain slug, for the chains its live API answered on 2026-11-17. */
export const KYBER_CHAINS = Object.freeze({
  1: 'ethereum',
  56: 'bsc',
  137: 'polygon',
  143: 'monad',
  4663: 'robinhood',
  8453: 'base',
  42161: 'arbitrum',
  43114: 'avalanche',
})

const getJson = async (url, init) => {
  const response = await fetch(url, { ...init, headers: { ...HEADERS, ...init?.headers }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  const data = await response.json().catch(() => ({}))
  return { response, data }
}

const numberOr = (value) => (Number.isFinite(Number(value)) ? Number(value) : null)

/**
 * @param {{chainId: number, fromToken: string, toToken: string, amount: string, fromAddress: string|null,
 *   slippage: number, fee: {bps: number, recipient: string}|null}} input
 * @returns {Promise<object|null>} A normalized quote (see swap/smartQuote.js), or null on no route.
 */
export const quoteKyber = async ({ chainId, fromToken, toToken, amount, fromAddress, slippage, fee }) => {
  const slug = KYBER_CHAINS[chainId]
  if (!slug) return null

  const params = new URLSearchParams({ tokenIn: fromToken, tokenOut: toToken, amountIn: amount })
  if (fee) {
    params.set('feeAmount', String(fee.bps))
    params.set('isInBps', 'true')
    params.set('chargeFeeBy', 'currency_in')
    params.set('feeReceiver', getAddress(fee.recipient))
  }
  const { response, data } = await getJson(`${KYBER}/${slug}/api/v1/routes?${params}`)
  const summary = data?.data?.routeSummary
  if (!response.ok || !summary?.amountOut) return null

  const inUsd = numberOr(summary.amountInUsd)
  const outUsd = numberOr(summary.amountOutUsd)
  // What the route loses beyond Hup's fee: pool price impact and the pools' own fees
  const priceImpact = inUsd && outUsd !== null ? Math.max(0, 1 - outUsd / (inUsd * (1 - (fee?.bps ?? 0) / 10_000))) : null
  const quote = {
    source: 'kyber',
    tool: 'KyberSwap',
    toAmount: String(summary.amountOut),
    toAmountUsd: outUsd,
    gasUsd: numberOr(summary.gasUsd),
    priceImpact,
    approvalAddress: data.data.routerAddress ? getAddress(data.data.routerAddress) : null,
    transaction: null,
  }
  if (!fromAddress) return quote

  const built = await getJson(`${KYBER}/${slug}/api/v1/route/build`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      routeSummary: summary,
      sender: fromAddress,
      recipient: fromAddress,
      slippageTolerance: Math.round(slippage * 10_000),
      deadline: Math.floor(Date.now() / 1000) + DEADLINE_SECONDS,
      source: 'hup',
    }),
  })
  const tx = built.data?.data
  if (!built.response.ok || !tx?.data || !tx.routerAddress) return null

  return {
    ...quote,
    toAmount: String(tx.amountOut ?? summary.amountOut),
    approvalAddress: getAddress(tx.routerAddress),
    transaction: { to: getAddress(tx.routerAddress), data: tx.data, value: BigInt(tx.transactionValue ?? 0).toString(), chainId },
  }
}
