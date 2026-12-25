/**
 * @file lib/ethereumExchange.js
 * @description Trading ETH and LYX on Ethereum through KyberSwap, called from the browser. Hup's fee
 * rides on KyberSwap's integrator fee and is always taken in ETH.
 */

import { getAddress, isAddress } from 'viem'
import { KYBER_ROUTER, LYX_ROUTE, MAX_SWAP_FEE_BPS, SWAP_SLIPPAGE_BPS } from '@/config/swap'

const KYBER = 'https://aggregator-api.kyberswap.com/ethereum/api/v1'
const NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE'
const TIMEOUT_MS = 15_000
const DEADLINE_SECONDS = 20 * 60
const BPS = 10_000n
// KyberSwap's own codes for "nothing trades this": no route, an amount too small or too large, and no such pool
const NO_ROUTE = new Set([4005, 4007, 4008, 4009, 4010, 4011])

const same = (left, right) => String(left ?? '').toLowerCase() === String(right ?? '').toLowerCase()
const unavailable = () => new Error('KyberSwap is not answering right now. Try again in a moment.')

const call = async (path, init) => {
  const response = await fetch(`${KYBER}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null)
  if (!response) throw unavailable()
  const body = await response.json().catch(() => null)
  return { ok: response.ok, code: body?.code, data: body?.data }
}

/**
 * Price a trade.
 * @param {{selling: 'ETH'|'LYX', amountIn: bigint, hup?: {bps: number, recipient: string|null}|null, trader?: string|null}} trade
 *   `hup` is the live fee, from hooks/useSwapFee.js.
 * @returns {Promise<object|null>} Null when there is no route. `lossBps` is what the trade loses to its
 *   own size, Hup's fee left out, or null when KyberSwap cannot value both sides.
 */
export async function quoteExchange({ selling, amountIn, hup = null, trader = null }) {
  const sellingEth = selling === 'ETH'
  // Paying yourself is only gas, and KyberSwap refuses it
  const feeBps = hup?.bps > 0 && isAddress(hup.recipient ?? '', { strict: false }) && !same(hup.recipient, trader) ? Math.min(hup.bps, MAX_SWAP_FEE_BPS) : 0

  const params = new URLSearchParams({ tokenIn: sellingEth ? NATIVE : LYX_ROUTE, tokenOut: sellingEth ? LYX_ROUTE : NATIVE, amountIn: String(amountIn) })
  if (feeBps > 0) {
    params.set('feeAmount', String(feeBps))
    params.set('isInBps', 'true')
    params.set('chargeFeeBy', sellingEth ? 'currency_in' : 'currency_out')
    params.set('feeReceiver', getAddress(hup.recipient.toLowerCase()))
  }

  const { ok, code, data } = await call(`/routes?${params}`)
  const summary = data?.routeSummary
  if (!ok || !summary) {
    // A refusal, a limit or an outage is not the same as having no route
    if (!NO_ROUTE.has(code)) throw unavailable()
    return null
  }

  const amountOut = BigInt(summary.amountOut)
  if (amountOut <= 0n) return null
  const bps = BigInt(feeBps)
  const usdIn = Number(summary.amountInUsd) || 0
  const usdOut = Number(summary.amountOutUsd) || 0
  const kept = 1 - feeBps / 10_000
  return {
    selling,
    amountIn,
    amountOut,
    minOut: (amountOut * (BPS - BigInt(SWAP_SLIPPAGE_BPS))) / BPS,
    feeBps,
    // In ETH either way. KyberSwap's output already has a fee charged on it taken off
    fee: sellingEth ? (amountIn * bps) / BPS : (amountOut * bps) / (BPS - bps),
    usdIn,
    usdOut,
    lossBps: usdIn > 0 && usdOut > 0 ? Math.max(0, Math.round((1 - usdOut / (usdIn * kept)) * 10_000)) : null,
    summary,
  }
}

/**
 * The transaction that makes a quoted trade, paid out to the account that sends it.
 * @returns {Promise<{to: string, data: string, value: bigint, minOut: bigint}>}
 */
export async function buildExchange(quote, account) {
  const { ok, data } = await call('/route/build', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      routeSummary: quote.summary,
      sender: account,
      recipient: account,
      slippageTolerance: SWAP_SLIPPAGE_BPS,
      deadline: Math.floor(Date.now() / 1000) + DEADLINE_SECONDS,
      source: 'hup',
    }),
  })
  if (!ok || !data?.data) throw new Error('KyberSwap could not prepare this trade. Try again in a moment.')

  const value = BigInt(data.transactionValue ?? 0)
  // The answer comes from outside, so what would be signed has to match what was asked for
  if (!same(data.routerAddress, KYBER_ROUTER) || value !== (quote.selling === 'ETH' ? quote.amountIn : 0n)) {
    throw new Error('KyberSwap answered with something Hup did not expect, so nothing was sent.')
  }
  const amountOut = BigInt(data.amountOut ?? quote.amountOut)
  return { to: KYBER_ROUTER, data: data.data, value, minOut: (amountOut * (BPS - BigInt(SWAP_SLIPPAGE_BPS))) / BPS }
}
