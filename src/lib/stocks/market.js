/**
 * @file lib/stocks/market.js
 * @description The stock market directory: every tradable tokenized stock across both issuers,
 * one row per underlying ticker, with its price and 24h move. Server-only.
 *
 * A ticker both issuers carry (NVDA on Base and on Robinhood Chain) is one row with two listings,
 * because to a reader it is one company.
 */

import { fetchUsdChange24h, priceKeyFor } from '@/lib/prices'
import { ISSUER_KEYS, issuerFor } from '@/config/stocks'
import { loadUniverse, publicStock } from '@/lib/stocks/universe'

const CACHE_TTL_MS = 5 * 60_000
const CHANGE_CHUNK = 60
const CHART_DAYS = 30
const FETCH_TIMEOUT_MS = 6000

let cache = null
const charts = new Map()

const changesFor = async (stocks) => {
  const keys = stocks.map((stock) => priceKeyFor(stock.chainId, stock.address)).filter(Boolean)
  const changes = new Map()
  for (let index = 0; index < keys.length; index += CHANGE_CHUNK) {
    for (const [key, value] of await fetchUsdChange24h(keys.slice(index, index + CHANGE_CHUNK))) changes.set(key, value)
  }
  return changes
}

/**
 * Every tradable stock, one row per ticker, cached for five minutes. An issuer whose list is
 * unreachable just contributes no rows, so one outage never empties the whole directory.
 * @returns {Promise<{stocks: object[], issuers: {key: string, available: boolean}[], updatedAt: string}>}
 */
export const loadMarket = async () => {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value

  const settled = await Promise.allSettled(ISSUER_KEYS.map((key) => loadUniverse(key)))
  const listed = settled.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  const changes = await changesFor(listed)

  const byTicker = new Map()
  for (const stock of listed) {
    const listing = {
      ...publicStock(stock),
      change24h: changes.get(priceKeyFor(stock.chainId, stock.address)) ?? null,
    }
    const row = byTicker.get(stock.ticker)
    if (row) {
      row.listings.push(listing)
      continue
    }
    byTicker.set(stock.ticker, {
      ticker: stock.ticker,
      name: stock.name,
      logo: stock.logo,
      themes: stock.themes,
      isFund: stock.isFund,
      listings: [listing],
    })
  }

  const stocks = [...byTicker.values()]
    .map((row) => {
      // The headline price and move: the first listing that has a 24h figure, else the first
      const lead = row.listings.find((listing) => listing.change24h !== null) ?? row.listings[0]
      return { ...row, logo: row.logo ?? row.listings.find((listing) => listing.logo)?.logo ?? null, price: lead.price, change24h: lead.change24h }
    })
    .sort((a, b) => a.ticker.localeCompare(b.ticker))

  const value = {
    stocks,
    issuers: ISSUER_KEYS.map((key, index) => ({ key, label: issuerFor(key).label, available: settled[index].status === 'fulfilled' })),
    updatedAt: new Date().toISOString(),
  }
  // A run with no issuer at all is not worth caching: try again on the next request
  if (stocks.length) cache = { at: Date.now(), value }
  return value
}

/** One ticker's row from the directory, or null. */
export const findMarketStock = async (ticker) => {
  const wanted = String(ticker ?? '').toUpperCase()
  return (await loadMarket()).stocks.find((row) => row.ticker === wanted) ?? null
}

/**
 * The chart ranges a stock page offers. DefiLlama's finest resolution for these tokens is four hours
 * (checked 2026-11-16: 1h and below return nothing), so a week is 4h points and longer is daily.
 */
export const CHART_RANGES = {
  '1W': { period: '4h', span: 42 },
  '1M': { period: '1d', span: CHART_DAYS },
  '3M': { period: '1d', span: 90 },
  '1Y': { period: '1d', span: 365 },
}

/** A range of prices from DefiLlama's chart endpoint (a month of daily closes by default). Empty on any failure. */
export const loadChart = async (listing, range = '1M') => {
  const key = priceKeyFor(listing.chainId, listing.address)
  const { period, span } = CHART_RANGES[range] ?? CHART_RANGES['1M']
  if (!key) return []
  const cacheKey = `${key}:${range}`
  const cached = charts.get(cacheKey)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS * 6) return cached.points
  try {
    const response = await fetch(`https://coins.llama.fi/chart/${key}?span=${span}&period=${period}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    const data = await response.json()
    const points = (data?.coins?.[key]?.prices ?? []).map((point) => ({ at: Number(point.timestamp) * 1000, price: Number(point.price) })).filter((point) => point.price > 0)
    charts.set(cacheKey, { at: Date.now(), points })
    return points
  } catch {
    return cached?.points ?? []
  }
}
