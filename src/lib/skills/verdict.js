/**
 * @file lib/skills/verdict.js
 * @description Trade Verdict skill: Token Security, Token Price and Smart Swap run together and
 * are judged into go / caution / avoid with plain reasons. Server-only.
 */

import { readTokenPrice } from '@/lib/skills/price'
import { isScreenable, readTokenSecurity } from '@/lib/skills/security'
import { smartQuote } from '@/lib/skills/swap/smartQuote'

// Thresholds a buyer can read back in the reasons
const LIQUIDITY_AVOID_USD = 1_000
const LIQUIDITY_CAUTION_USD = 25_000
const IMPACT_CAUTION = 0.03
const IMPACT_AVOID = 0.15

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })
const pct = (fraction) => `${Math.round(fraction * 1000) / 10}%`

/**
 * The judgement from the three parts, any of which may be missing. Pure; exported for tests.
 * @param {{security: object|null, price: object|null, quote: object|null}} parts
 * @returns {{verdict: 'go'|'caution'|'avoid', score: number, reasons: string[]}}
 */
export const judge = ({ security, price, quote }) => {
  const avoid = []
  const caution = []

  if (security) {
    for (const entry of security.flags.filter((item) => item.severity === 'high')) avoid.push(entry.label)
    if (security.risk === 'medium') caution.push(`Security score ${security.score}/100`)
    if (security.coverage === 'basic') caution.push('Only basic security checks cover this token')
  } else {
    caution.push('No security data for this token')
  }

  const liquidity = price?.liquidityUsd
  if (liquidity != null && liquidity < LIQUIDITY_AVOID_USD) avoid.push(`Almost no liquidity: ${usd.format(liquidity)}`)
  else if (liquidity != null && liquidity < LIQUIDITY_CAUTION_USD) caution.push(`Liquidity is thin: ${usd.format(liquidity)}`)
  if (!price) caution.push('No market price found')

  if (!quote) caution.push('No swap route right now')
  else if (quote.priceImpact != null && quote.priceImpact >= IMPACT_AVOID) avoid.push(`Price impact ${pct(quote.priceImpact)}`)
  else if (quote.priceImpact != null && quote.priceImpact >= IMPACT_CAUTION) caution.push(`Price impact ${pct(quote.priceImpact)}`)
  if (quote?.simulation === 'reverted') avoid.push('The swap would fail onchain')

  const base = security?.score ?? 60
  const score = Math.max(0, Math.min(100, base - caution.length * 10 - avoid.length * 30))
  const verdict = avoid.length > 0 ? 'avoid' : caution.length > 0 ? 'caution' : 'go'
  return { verdict, score: verdict === 'avoid' ? Math.min(score, 30) : score, reasons: [...avoid, ...caution] }
}

/**
 * Verdict on buying `token` with `amount` of `payWith`.
 * @param {{chainId: number, token: string, payWith: string, amount: string, fromAddress: string|null, slippage: number}} input
 * @returns {Promise<object>}
 */
export const readTradeVerdict = async ({ chainId, token, payWith, amount, fromAddress, slippage }) => {
  const [security, price, swap] = await Promise.all([
    isScreenable(token) ? readTokenSecurity(chainId, token).catch(() => null) : null,
    readTokenPrice(chainId, token).catch(() => null),
    smartQuote({ chainId, fromToken: payWith, toToken: token, amount, fromAddress, slippage }).catch(() => null),
  ])
  const quote = swap?.best ?? null

  return {
    chainId,
    token,
    ...judge({ security, price, quote }),
    security: security && { risk: security.risk, score: security.score, coverage: security.coverage, flags: security.flags, tax: security.tax },
    price: price && { symbol: price.symbol, priceUsd: price.priceUsd, change24h: price.change24h, liquidityUsd: price.liquidityUsd, volume24hUsd: price.volume24hUsd },
    quote: quote && {
      source: quote.source,
      toAmount: quote.toAmount,
      toAmountMin: quote.toAmountMin,
      netUsd: quote.netUsd,
      gasUsd: quote.gasUsd,
      priceImpact: quote.priceImpact,
      simulation: quote.simulation,
      approvalAddress: quote.approvalAddress,
      transaction: quote.transaction,
    },
    alternatives: swap?.alternatives ?? [],
  }
}
