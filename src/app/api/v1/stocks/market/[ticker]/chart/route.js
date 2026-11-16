/**
 * @file app/api/v1/stocks/market/[ticker]/chart/route.js
 * @description One listing's price history for a chart range (lib/stocks/market.js CHART_RANGES).
 *
 * GET ?issuer=coinbase&range=1W|1M|3M|1Y  ->  { points: [{ at, price }] }
 */

import { CHART_RANGES, findMarketStock, loadChart } from '@/lib/stocks/market'
import { fail, ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

const CACHE_CONTROL = 'public, max-age=120, s-maxage=600, stale-while-revalidate=1800'

export async function GET(request, { params }) {
  const { ticker } = await params
  const search = new URL(request.url).searchParams
  const wanted = String(ticker ?? '').toUpperCase()
  const range = search.get('range') || '1M'
  if (!/^[A-Z][A-Z0-9.]{0,9}$/.test(wanted) || !CHART_RANGES[range]) return fail('Unknown chart', 404)
  try {
    const stock = await findMarketStock(wanted)
    const listing = stock?.listings.find((item) => item.issuer === search.get('issuer')) ?? stock?.listings[0]
    if (!listing) return fail(`$${wanted} is not tradable as a tokenized stock right now`, 404)
    return ok({ points: await loadChart(listing, range) }, { headers: { 'Cache-Control': CACHE_CONTROL } })
  } catch (error) {
    console.error('[stocks] chart failed:', wanted, error?.message)
    return fail('This chart is unavailable right now.', 503)
  }
}
