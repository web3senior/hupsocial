/**
 * @file lib/launchpad/pairPrices.js
 * @description USD prices of every listed pair (launchpad_pairs, via config/launchpadStocks.js), keyed by pair address,
 * for lib/launchpad/pairs.js to turn stock amounts into ETH. DefiLlama through lib/prices.js, so
 * cached for five minutes and best-effort: a missing price is null. Server-only.
 */

import { ETH_PAIR, listedStocks, nativePairList } from '@/config/launchpadStocks'
import { loadListedStocks } from '@/lib/launchpad/pairList'
import { fetchUsdPrices } from '@/lib/prices'

/**
 * @returns {Promise<Record<string, number|null>>} pair usdKey -> USD: ETH at the zero address, each
 * stock at its address, and each non-ETH gas coin at `native:<chain>` (MON, BNB, AVAX)
 */
export async function pairUsdPrices() {
  await loadListedStocks()
  const pairs = [ETH_PAIR, ...nativePairList(), ...listedStocks()]
  const prices = await fetchUsdPrices(pairs.map((pair) => pair.priceKey))
  return Object.fromEntries(pairs.map((pair) => [pair.usdKey ?? pair.address, prices.get(pair.priceKey) ?? null]))
}
