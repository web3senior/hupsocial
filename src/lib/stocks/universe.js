/**
 * @file lib/stocks/universe.js
 * @description The stocks a basket can actually hold, per issuer, read from the issuers' own
 * public APIs and priced through DefiLlama. Server-only.
 *
 * "Listed" is not "tradable". Coinbase lists every stock it has deployed, but most were never
 * minted, so their supply is zero and no pool holds them: only a stock with a positive supply and
 * no paused transfers counts. Robinhood lists active assets only, and a trading halt from its
 * price endpoint takes one out. A stock with no market price is left out too: a weight can't be
 * computed for it, and a trade has nothing to check its quote against.
 *
 * Tokens are identified by address, never by symbol: the issuers' metadata is mutable, and any
 * token can call itself NVDA.
 */

import { getAddress, isAddress, isAddressEqual } from 'viem'
import { BSTOCKS, BSTOCKS_BEACON, ONDO_BEACON, STOCK_ISSUERS, ETF_TICKERS, issuerFor, themesOfTicker } from '@/config/stocks'
import ONDO_STOCKS from '@/config/ondoStocks.json'
import { getServerPublicClient } from '@/lib/serverPublicClient'
import { fetchUsdPrices, priceKeyFor } from '@/lib/prices'

const CACHE_TTL_MS = 10 * 60_000
const FETCH_TIMEOUT_MS = 8000
// DefiLlama takes keys in the URL; this keeps one request well under any URL limit
const PRICE_CHUNK = 60
const DESCRIPTION_MAX_CHARS = 280

const cache = new Map()

// A 403 is not retried: Robinhood answers it to requests from sanctioned jurisdictions, and that
// won't change a second later. Rate limits and server errors get one more try.
const RETRY_STATUSES = new Set([429, 500, 502, 503, 504])
const RETRY_DELAY_MS = 1500

const getJson = async (url, attempt = 0) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { Accept: 'application/json' } })
  if (!response.ok && attempt === 0 && RETRY_STATUSES.has(response.status)) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS))
    return getJson(url, 1)
  }
  if (!response.ok) throw new Error(`${new URL(url).hostname} answered ${response.status}`)
  return response.json()
}

// The issuers' descriptions open with boilerplate about the token wrapper; the first plain
// sentence after it is the useful part, and it is trimmed so a prompt can carry dozens
const shortDescription = (text) =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, DESCRIPTION_MAX_CHARS)

// B20's PausableFeature enum: TRANSFER = 0, MINT = 1, BURN = 2, SEIZE = 3
// (docs.base.org/specifications/b20/concepts/roles-and-pause). The API sends paused_features as an
// array of int64, read here as those ordinals; a name like "TRANSFER" is accepted too. Only a
// paused transfer stops trading: a paused mint or burn touches the issuer's authorized participants.
const B20_TRANSFER = 0
const isTransferPaused = (features) =>
  (Array.isArray(features) ? features : []).some((feature) => (/^\d+$/.test(String(feature)) && Number(feature) === B20_TRANSFER) || /transfer/i.test(String(feature)))

let coinbaseRows = null

/** Every page of Coinbase's list, minted or not, cached as long as a universe. */
const fetchCoinbaseRows = async () => {
  if (coinbaseRows && Date.now() - coinbaseRows.at < CACHE_TTL_MS) return coinbaseRows.rows
  const issuer = STOCK_ISSUERS.coinbase
  const rows = []
  let pageToken = ''
  // Ten pages of 500 is far past today's list; the bound only stops a looping token
  for (let page = 0; page < 10; page += 1) {
    const url = `${issuer.apiBase}?page_size=500${pageToken ? `&page_token=${encodeURIComponent(pageToken)}` : ''}`
    const data = await getJson(url)
    rows.push(...(data.tokens ?? []))
    pageToken = data.next_page_token
    if (!pageToken) break
  }
  coinbaseRows = { at: Date.now(), rows }
  return rows
}

/**
 * Company logos by underlying ticker, from Coinbase's whole list. Coinbase deploys far more stocks
 * than it mints, and every one carries a real company icon, while Robinhood's own logo URLs serve
 * one generic placeholder image for every stock. So a Robinhood stock shows Coinbase's icon for
 * the same company when there is one, and a ticker monogram (components/stocks/StockLogo) otherwise. Empty when Coinbase is unreachable: logos are cosmetic.
 */
const coinbaseIcons = async () => {
  const issuer = STOCK_ISSUERS.coinbase
  try {
    const rows = await fetchCoinbaseRows()
    return new Map(rows.filter((row) => /^https:\/\//.test(row.icon_url ?? '')).map((row) => [issuer.tickerOf(row.symbol), row.icon_url]))
  } catch {
    return new Map()
  }
}

/** Coinbase's list reduced to minted, unpaused tokens. */
const readCoinbase = async () => {
  const issuer = STOCK_ISSUERS.coinbase
  const rows = await fetchCoinbaseRows()

  return rows
    .filter((row) => isAddress(row.contract_address ?? '') && Number(row.total_supply) > 0)
    .filter((row) => !isTransferPaused(row.paused_features))
    .map((row) => ({
      issuer: issuer.key,
      chainId: issuer.chainId,
      address: getAddress(row.contract_address),
      symbol: row.symbol,
      ticker: issuer.tickerOf(row.symbol),
      name: row.name,
      decimals: Number(row.decimals),
      multiplier: Number(row.multiplier) || 1,
      logo: row.icon_url || null,
      isin: row.isin || null,
      about: shortDescription(row.description),
      referencePrice: Number(row.nav_price) || null,
      referencePriceAt: row.nav_price_updated_at || null,
      prospectus: `${issuer.apiBase}/prospectus/${encodeURIComponent(row.symbol)}`,
    }))
}

/** Robinhood's active assets on Robinhood Chain. */
const readRobinhood = async () => {
  const issuer = STOCK_ISSUERS.robinhood
  const [data, icons] = await Promise.all([getJson(`${issuer.apiBase}/assets`), coinbaseIcons()])

  return (data.assets ?? [])
    .filter((row) => row.status === 'ASSET_STATUS_ACTIVE')
    .map((row) => ({ row, deployment: (row.deployments ?? []).find((item) => Number(item.chainId) === issuer.chainId) }))
    .filter(({ deployment }) => isAddress(deployment?.contractAddress ?? ''))
    .map(({ row, deployment }) => ({
      issuer: issuer.key,
      chainId: issuer.chainId,
      address: getAddress(deployment.contractAddress),
      symbol: row.tokenSymbol,
      ticker: issuer.tickerOf(row.tokenSymbol),
      // "Salesforce • Robinhood Token" → "Salesforce"
      name: String(row.tokenName || row.tokenSymbol).split('•')[0].trim(),
      decimals: Number(row.tokenDecimals) || 18,
      multiplier: Number(row.currentMultiplier) || 1,
      pendingMultiplier: Number(row.pendingMultiplier) || null,
      // Robinhood's logoUrl serves the same placeholder image for every stock, so it is never used
      logo: icons.get(issuer.tickerOf(row.tokenSymbol)) || null,
      isin: row.isin || null,
      about: '',
      referencePrice: null,
      referencePriceAt: null,
      prospectus: 'https://docs.robinhood.com/rhj',
    }))
}

// EIP-1967's beacon slot: every genuine bStock and Ondo stock is a beacon proxy whose slot holds
// its issuer's beacon
const BEACON_SLOT = '0xa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6cb3582b35133d50'

/**
 * The tokens of a curated list whose beacon slot still points at the issuer's beacon. A token
 * that fails (or can't be read) is dropped, never trusted on its name. The server client batches
 * the reads into a few JSON-RPC requests.
 */
const withGenuineBeacon = async (issuer, tokens, beacon) => {
  const client = getServerPublicClient(issuer.chainId)
  if (!client) throw new Error(`No ${issuer.chainName} RPC`)
  const slots = await Promise.all(tokens.map((token) => client.getStorageAt({ address: getAddress(token.address), slot: BEACON_SLOT }).catch(() => null)))
  const genuine = tokens.filter((token, index) => slots[index] && isAddressEqual(`0x${slots[index].slice(-40)}`, beacon))
  // Every read failing means the RPC is down, not that every token turned fake
  if (!genuine.length) throw new Error(`${issuer.label} beacon check failed for every token`)
  return genuine
}

/** Binance's bStocks: the curated list, beacon-checked. */
const readBinance = async () => {
  const issuer = STOCK_ISSUERS.binance
  const [icons, genuine] = await Promise.all([coinbaseIcons(), withGenuineBeacon(issuer, BSTOCKS, BSTOCKS_BEACON)])

  return genuine.map((token) => ({
    issuer: issuer.key,
    chainId: issuer.chainId,
    address: getAddress(token.address),
    symbol: token.symbol,
    ticker: issuer.tickerOf(token.symbol),
    name: token.name,
    decimals: 18,
    multiplier: 1,
    logo: icons.get(issuer.tickerOf(token.symbol)) || `https://s2.coinmarketcap.com/static/img/coins/64x64/${token.cmc}.png`,
    isin: null,
    about: '',
    referencePrice: null,
    referencePriceAt: null,
    prospectus: 'https://www.binance.com/en/support/announcement',
  }))
}

/** Ondo's stocks on Ethereum: config/ondoStocks.json, beacon-checked. */
const readOndo = async () => {
  const issuer = STOCK_ISSUERS.ondo
  const [icons, genuine] = await Promise.all([coinbaseIcons(), withGenuineBeacon(issuer, ONDO_STOCKS, ONDO_BEACON)])

  return genuine.map((token) => ({
    issuer: issuer.key,
    chainId: issuer.chainId,
    address: getAddress(token.address),
    symbol: token.symbol,
    ticker: issuer.tickerOf(token.symbol),
    name: token.name,
    decimals: token.decimals,
    multiplier: 1,
    logo: icons.get(issuer.tickerOf(token.symbol)) || null,
    isin: null,
    about: '',
    referencePrice: null,
    referencePriceAt: null,
    prospectus: 'https://ondo.finance',
  }))
}

const READERS = { coinbase: readCoinbase, robinhood: readRobinhood, binance: readBinance, ondo: readOndo }

/** Market prices for a list of stocks, keyed by address. */
const priceStocks = async (stocks) => {
  const keys = stocks.map((stock) => priceKeyFor(stock.chainId, stock.address)).filter(Boolean)
  const prices = new Map()
  for (let index = 0; index < keys.length; index += PRICE_CHUNK) {
    const chunk = await fetchUsdPrices(keys.slice(index, index + PRICE_CHUNK))
    for (const [key, price] of chunk) prices.set(key, price)
  }
  return prices
}

/**
 * The tradable universe of one issuer, cached for ten minutes per process.
 * @param {'coinbase'|'robinhood'|'binance'|'ondo'} issuerKey
 * @returns {Promise<object[]>} Stocks sorted by ticker, each with `price` (USD per token) and `themes`.
 * @throws When the issuer's API is down and nothing is cached.
 */
export const loadUniverse = async (issuerKey) => {
  const issuer = issuerFor(issuerKey)
  if (!issuer) throw new Error('Unknown issuer')

  const cached = cache.get(issuer.key)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.stocks

  try {
    const listed = await READERS[issuer.key]()
    const prices = await priceStocks(listed)
    const stocks = listed
      .map((stock) => {
        const price = prices.get(priceKeyFor(stock.chainId, stock.address))
        return {
          ...stock,
          price: Number.isFinite(price) && price > 0 ? price : null,
          themes: themesOfTicker(stock.ticker),
          isFund: ETF_TICKERS.has(stock.ticker),
        }
      })
      // A token with no market price has no pool worth trading: DefiLlama prices from pools
      .filter((stock) => stock.price !== null)
      .sort((a, b) => a.ticker.localeCompare(b.ticker))
    cache.set(issuer.key, { at: Date.now(), stocks })
    return stocks
  } catch (error) {
    // A stale list beats none: an issuer outage shouldn't take every basket page down with it
    if (cached) return cached.stocks
    // A status and a sentence the owner can act on, rather than a bare "Something went wrong"
    console.error(`[stocks] ${issuer.key} list unreachable:`, error?.message)
    throw Object.assign(new Error(`${issuer.label}'s stock list can't be reached right now. Try again in a minute, or pick another issuer.`), { status: 503 })
  }
}

/** One stock of an issuer's universe by address, or null. */
export const findStock = async (issuerKey, address) => {
  if (!isAddress(address ?? '')) return null
  const wanted = getAddress(address)
  return (await loadUniverse(issuerKey)).find((stock) => stock.address === wanted) ?? null
}

/** Stocks keyed by address, for joining holdings and targets. */
export const universeByAddress = async (issuerKey) => new Map((await loadUniverse(issuerKey)).map((stock) => [stock.address, stock]))

/** The public shape a browser gets: no long text, nothing it can't render. */
export const publicStock = (stock) => ({
  issuer: stock.issuer,
  chainId: stock.chainId,
  address: stock.address,
  symbol: stock.symbol,
  ticker: stock.ticker,
  name: stock.name,
  decimals: stock.decimals,
  multiplier: stock.multiplier,
  logo: stock.logo,
  price: stock.price,
  themes: stock.themes,
  isFund: stock.isFund,
})
