/**
 * @file api/v1/skills/swap/quote/route.js
 * @description Smart Swap skill, free: the best route across aggregators, after gas, built as a
 * transaction for one wallet. Hup earns the swap fee inside that transaction, so the quote itself
 * costs nothing — bounded per caller instead, since every call fans out to several upstreams.
 */

import { smartQuote } from '@/lib/skills/swap/smartQuote'
import { logSkillCall } from '@/lib/skills/calls'
import { fail, ok, parseAmount, parseChain, parseToken, parseWallet, queryOf } from '@/lib/skills/input'

export const runtime = 'nodejs'

const DEFAULT_SLIPPAGE = 0.01
const MIN_SLIPPAGE = 0.001
const MAX_SLIPPAGE = 0.05
const PER_MINUTE = 30

// Per-instance window: enough to stop one script hammering the upstreams, not a quota system
const windows = new Map()
const allow = (key) => {
  const minute = Math.floor(Date.now() / 60_000)
  const entry = windows.get(key)
  if (!entry || entry.minute !== minute) {
    if (windows.size > 10_000) windows.clear()
    windows.set(key, { minute, count: 1 })
    return true
  }
  entry.count += 1
  return entry.count <= PER_MINUTE
}

const callerOf = (request) => request.headers.get('x-forwarded-for')?.split(',')[0].trim() || request.headers.get('x-real-ip') || 'local'

export async function GET(request) {
  const query = queryOf(request)
  const { chainId, error } = parseChain('smart-swap', query('chainId'))
  if (error) return error

  const fromToken = parseToken(chainId, query('fromToken'))
  const toToken = parseToken(chainId, query('toToken'))
  const amount = parseAmount(query('amount'))
  const fromAddress = parseWallet(chainId, query('fromAddress'))
  const slippage = query('slippage') === null ? DEFAULT_SLIPPAGE : Number(query('slippage'))
  if (!fromToken || !toToken) return fail('fromToken and toToken must be token addresses (or Solana mints), or "native"')
  if (fromToken === toToken) return fail('fromToken and toToken must differ')
  if (!amount) return fail('amount must be a positive integer in fromToken’s smallest unit')
  if (!fromAddress) return fail('fromAddress must be the wallet that will sign')
  if (!Number.isFinite(slippage) || slippage < MIN_SLIPPAGE || slippage > MAX_SLIPPAGE) return fail(`slippage must be between ${MIN_SLIPPAGE} and ${MAX_SLIPPAGE}`)

  if (!allow(callerOf(request)) || !allow(`wallet:${fromAddress}`)) return fail('Too many quotes; try again in a minute', 429)

  const startedAt = Date.now()
  try {
    const result = await smartQuote({ chainId, fromToken, toToken, amount, fromAddress, slippage })
    if (!result) return fail('No route for this swap right now. Try a smaller amount, or again in a minute.', 404)
    logSkillCall({ endpoint: 'swap-quote', chainId, status: 'free', payer: String(fromAddress), latencyMs: Date.now() - startedAt })
    return ok(result)
  } catch (err) {
    console.error('[skills] swap quote:', err)
    return fail('Swap sources are unavailable', 502)
  }
}
