/**
 * @file app/api/v1/stocks/market/route.js
 * @description The stock market directory: every tradable tokenized stock across Coinbase (Base)
 * and Robinhood (Robinhood Chain), one row per ticker, with its price and 24h move. Public.
 */

import { loadMarket } from '@/lib/stocks/market'
import { tradeStats } from '@/lib/stocks/trades'
import { fail, ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

const CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=900'

export async function GET() {
  try {
    // Hup's own trading rides along: counted fresh, while the market list itself is cached
    const [market, hup] = await Promise.all([loadMarket(), tradeStats().catch(() => null)])
    if (!market.stocks.length) return fail('The stock lists are unavailable right now. Try again in a minute.', 503)
    return ok({ ...market, hup }, { headers: { 'Cache-Control': CACHE_CONTROL } })
  } catch (error) {
    console.error('[stocks] market failed:', error?.message)
    return fail('The stock lists are unavailable right now. Try again in a minute.', 503)
  }
}
