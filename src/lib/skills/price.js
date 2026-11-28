/**
 * @file lib/skills/price.js
 * @description Token Price skill: USD price, 24h change and market numbers for one token on any
 * Hup mainnet. GeckoTerminal leads (fresher, carries liquidity and FDV); DefiLlama fills the price
 * and supplies the 24h change. Server-only.
 */

import { GECKOTERMINAL_NETWORKS } from '@/lib/tokenLogos'
import { fetchUsdChange24h, fetchUsdPrices, priceKeyFor } from '@/lib/prices'
import { NATIVE_EVM, WSOL_MINT, isSolana } from '@/lib/skills/tokens'

const GECKOTERMINAL = 'https://api.geckoterminal.com/api/v2/networks'
const FETCH_TIMEOUT_MS = 4000
// A paid price must be fresh; 15s keeps a burst from one agent off the public rate limit
const CACHE_TTL_MS = 15_000
const MAX_CACHE_ENTRIES = 1000
const ZERO = '0x0000000000000000000000000000000000000000'

const cache = new Map()

const toNumber = (value) => {
  if (value === null || value === undefined || value === '') return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

const geckoNetwork = (chainId) => (isSolana(chainId) ? 'solana' : GECKOTERMINAL_NETWORKS[Number(chainId)] ?? null)

/** DefiLlama key: native tokens by coingecko id, everything else by chain slug and address. */
const llamaKey = (chainId, token) => {
  if (isSolana(chainId)) return token === WSOL_MINT ? 'coingecko:solana' : `solana:${token}`
  return priceKeyFor(Number(chainId), token === NATIVE_EVM ? ZERO : token.toLowerCase())
}

const fetchGecko = async (chainId, token) => {
  const network = geckoNetwork(chainId)
  // GeckoTerminal indexes pool tokens, not a chain's gas coin (wSOL is a real mint, so it is fine)
  if (!network || token === NATIVE_EVM) return null
  try {
    const address = isSolana(chainId) ? token : token.toLowerCase()
    const response = await fetch(`${GECKOTERMINAL}/${network}/tokens/${address}`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!response.ok) return null
    const attributes = (await response.json())?.data?.attributes
    if (!attributes) return null
    return {
      symbol: attributes.symbol ?? null,
      name: attributes.name ?? null,
      decimals: toNumber(attributes.decimals),
      priceUsd: toNumber(attributes.price_usd),
      liquidityUsd: toNumber(attributes.total_reserve_in_usd),
      volume24hUsd: toNumber(attributes.volume_usd?.h24),
      fdvUsd: toNumber(attributes.fdv_usd),
      marketCapUsd: toNumber(attributes.market_cap_usd),
    }
  } catch {
    return null
  }
}

/**
 * Price and market numbers for one token.
 * @param {number} chainId
 * @param {string} token As parsed by lib/skills/input parseToken.
 * @returns {Promise<object|null>} null when no source prices it.
 */
export const readTokenPrice = async (chainId, token) => {
  const cacheKey = `${chainId}:${token}`
  const hit = cache.get(cacheKey)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value

  const key = llamaKey(chainId, token)
  const [gecko, prices, changes] = await Promise.all([
    fetchGecko(chainId, token),
    key ? fetchUsdPrices([key]) : new Map(),
    key ? fetchUsdChange24h([key]) : new Map(),
  ])

  const priceUsd = gecko?.priceUsd ?? prices.get(key) ?? null
  const value =
    priceUsd === null
      ? null
      : {
          chainId,
          token,
          symbol: gecko?.symbol ?? null,
          name: gecko?.name ?? null,
          decimals: gecko?.decimals ?? null,
          priceUsd,
          change24h: changes.get(key) ?? null,
          liquidityUsd: gecko?.liquidityUsd ?? null,
          volume24hUsd: gecko?.volume24hUsd ?? null,
          fdvUsd: gecko?.fdvUsd ?? null,
          marketCapUsd: gecko?.marketCapUsd ?? null,
          sources: [gecko?.priceUsd != null && 'geckoterminal', prices.has(key) && 'defillama'].filter(Boolean),
          at: new Date().toISOString(),
        }

  if (cache.size >= MAX_CACHE_ENTRIES) cache.clear()
  cache.set(cacheKey, { at: Date.now(), value })
  return value
}
