/**
 * @file app/api/v1/stocks/market/[ticker]/route.js
 * @description One stock: its directory row and a month of daily prices per listing. Public.
 */

import { findMarketStock, loadChart } from '@/lib/stocks/market'
import { fail, ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

const CACHE_CONTROL = 'public, max-age=60, s-maxage=300, stale-while-revalidate=900'

export async function GET(request, { params }) {
  const { ticker } = await params
  const wanted = String(ticker ?? '').toUpperCase()
  if (!/^[A-Z][A-Z0-9.]{0,9}$/.test(wanted)) return fail('Unknown ticker', 404)
  try {
    const stock = await findMarketStock(wanted)
    if (!stock) return fail(`$${wanted} is not tradable as a tokenized stock right now`, 404)
    const charts = await Promise.all(stock.listings.map((listing) => loadChart(listing)))
    return ok(
      { stock, charts: Object.fromEntries(stock.listings.map((listing, index) => [listing.issuer, charts[index]])) },
      { headers: { 'Cache-Control': CACHE_CONTROL } },
    )
  } catch (error) {
    console.error('[stocks] stock detail failed:', wanted, error?.message)
    return fail('This stock is unavailable right now. Try again in a minute.', 503)
  }
}
