/**
 * @file lib/skills/swap/smartQuote.js
 * @description Smart Swap: asks every source that covers the chain at once, ranks the routes by
 * what reaches the wallet after gas, and simulates the winner before handing it back. Server-only.
 *
 * Fairness: Hup's fee is applied on every source (Kyber from the input, Velora from the output),
 * so each source's reported output is already net of it and the ranking compares like with like.
 */

import { ethers } from 'ethers'
import { STOCK_TRADE_FEE } from '@/config/stocks'
import { withServerProvider } from '@/lib/serverRpc'
import { NATIVE_EVM, isSolana } from '@/lib/skills/tokens'
import { quoteKyber } from '@/lib/skills/swap/kyber'
import { quoteVelora } from '@/lib/skills/swap/velora'
import { quoteJupiter } from '@/lib/skills/swap/jupiter'

const ERC20 = [
  'function decimals() view returns (uint8)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
]
const SIMULATE_TOP = 2
const decimalsCache = new Map()

/**
 * Hup's swap fee: the stocks fee, so every Hup swap costs the same. Null when switched off, and
 * when the trader is the fee wallet itself — paying yourself is pointless, and Kyber's built route
 * reverts "sender != recipient" when the fee moves from sender to recipient (stocks hit this
 * 2026-11-16).
 */
const hupFee = (fromAddress) => {
  if (!STOCK_TRADE_FEE.active || STOCK_TRADE_FEE.bps <= 0) return null
  if (fromAddress && String(fromAddress).toLowerCase() === STOCK_TRADE_FEE.recipient.toLowerCase()) return null
  return { bps: STOCK_TRADE_FEE.bps, recipient: STOCK_TRADE_FEE.recipient }
}

/** A token's decimals (18 for the gas token), cached for the process; null when unreadable. */
export const tokenDecimals = async (chainId, token) => {
  if (token === NATIVE_EVM) return 18
  const key = `${chainId}:${token}`
  if (decimalsCache.has(key)) return decimalsCache.get(key)
  try {
    const decimals = Number(await withServerProvider(chainId, (provider) => new ethers.Contract(token, ERC20, provider).decimals()))
    decimalsCache.set(key, decimals)
    return decimals
  } catch {
    return null
  }
}

const minimumOf = (amount, slippage) => ((BigInt(amount) * BigInt(Math.round((1 - slippage) * 10_000))) / 10_000n).toString()

/**
 * Orders quotes best first by net USD (output value minus gas) when every quote can be valued,
 * else by raw output. Missing USD values are filled from the token's unit price as implied by any
 * quote that has one. Pure; exported for tests.
 * @param {object[]} quotes Normalized quotes.
 * @param {number|null} toDecimals
 * @returns {object[]} New objects with `netUsd` set (or null), best first.
 */
export const rankQuotes = (quotes, toDecimals) => {
  const units = (quote) => Number(quote.toAmount) / 10 ** (toDecimals ?? 0)
  const priced = quotes.find((quote) => quote.toAmountUsd != null && Number(quote.toAmount) > 0)
  const unitUsd = priced && toDecimals != null ? priced.toAmountUsd / units(priced) : null

  const valued = quotes.map((quote) => {
    const outUsd = quote.toAmountUsd ?? (unitUsd != null ? units(quote) * unitUsd : null)
    return { ...quote, netUsd: outUsd == null ? null : Math.round((outUsd - (quote.gasUsd ?? 0)) * 10_000) / 10_000 }
  })
  const allValued = valued.every((quote) => quote.netUsd != null)
  return valued.sort((a, b) => {
    if (allValued && a.netUsd !== b.netUsd) return b.netUsd - a.netUsd
    const diff = BigInt(b.toAmount) - BigInt(a.toAmount)
    return diff > 0n ? 1 : diff < 0n ? -1 : 0
  })
}

/**
 * Whether the wallet could send this transaction right now: approval and balance first (a call
 * without them always reverts, which would say nothing about the route), then an eth_call.
 * @returns {Promise<'ok'|'reverted'|'needs_approval'|'insufficient_balance'|'unavailable'>}
 */
const simulate = async ({ chainId, fromToken, amount, fromAddress }, quote) => {
  try {
    return await withServerProvider(chainId, async (provider) => {
      if (fromToken !== NATIVE_EVM) {
        const token = new ethers.Contract(fromToken, ERC20, provider)
        const [allowance, balance] = await Promise.all([token.allowance(fromAddress, quote.approvalAddress), token.balanceOf(fromAddress)])
        if (balance < BigInt(amount)) return 'insufficient_balance'
        if (allowance < BigInt(amount)) return 'needs_approval'
      } else if ((await provider.getBalance(fromAddress)) < BigInt(amount)) {
        return 'insufficient_balance'
      }
      try {
        await provider.call({ from: fromAddress, to: quote.transaction.to, data: quote.transaction.data, value: BigInt(quote.transaction.value) })
        return 'ok'
      } catch (error) {
        // A revert is the chain's answer; anything else is the RPC failing, which withServerProvider retries
        if (error?.code === 'CALL_EXCEPTION') return 'reverted'
        throw error
      }
    })
  } catch {
    return 'unavailable'
  }
}

const summarize = (quote, best) => ({
  source: quote.source,
  tool: quote.tool,
  toAmount: quote.toAmount,
  netUsd: quote.netUsd,
  gasUsd: quote.gasUsd,
  diffUsd: quote.netUsd != null && best.netUsd != null ? Math.round((quote.netUsd - best.netUsd) * 100) / 100 : null,
})

/**
 * The best route for one swap, with the alternatives it beat.
 * @param {{chainId: number, fromToken: string, toToken: string, amount: string, fromAddress: string|null, slippage: number}} input
 * @returns {Promise<{best: object, alternatives: object[], savedUsd: number|null, fee: {bps: number}|null}|null>}
 *   null when no source has a route.
 */
export const smartQuote = async (input) => {
  const { chainId, fromToken, toToken, amount, slippage, fromAddress } = input
  const solana = isSolana(chainId)
  const fee = solana ? null : hupFee(fromAddress)
  const [fromDecimals, toDecimals] = solana ? [null, null] : await Promise.all([tokenDecimals(chainId, fromToken), tokenDecimals(chainId, toToken)])

  const request = { ...input, fee, fromDecimals, toDecimals }
  const sources = solana ? [quoteJupiter(request)] : [quoteKyber(request), quoteVelora(request)]
  const quotes = (await Promise.allSettled(sources)).map((result) => (result.status === 'fulfilled' ? result.value : null)).filter(Boolean)
  if (quotes.length === 0) return null

  const ranked = rankQuotes(quotes, toDecimals)
  let best = ranked[0]
  let simulation = null

  // Simulate the leaders in order; a route that would revert gives way to the next one
  if (!solana && fromAddress && best.transaction) {
    for (const candidate of ranked.slice(0, SIMULATE_TOP).filter((quote) => quote.transaction)) {
      simulation = await simulate(input, candidate)
      best = candidate
      if (simulation !== 'reverted') break
    }
  }

  const rest = ranked.filter((quote) => quote !== best)
  const worst = ranked[ranked.length - 1]
  return {
    best: {
      ...best,
      toAmountMin: best.toAmountMin ?? minimumOf(best.toAmount, slippage),
      simulated: simulation === 'ok' ? true : simulation === 'reverted' ? false : null,
      simulation,
    },
    alternatives: rest.map((quote) => summarize(quote, best)),
    savedUsd: ranked.length > 1 && best.netUsd != null && worst.netUsd != null ? Math.round((best.netUsd - worst.netUsd) * 100) / 100 : null,
    fee: fee ? { bps: fee.bps } : null,
  }
}
