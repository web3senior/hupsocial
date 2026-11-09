/**
 * @file lib/launchpad/pairs.js
 * @description Bringing every chain's market to one unit. A coin's pair is set per chain, so one
 * market may price it in ETH and another in a stock; the app compares them, charts them and
 * measures graduation in ETH, as it always has. A stock amount becomes ETH through the two USD
 * prices (stock / ETH), read when the trade is recorded or the market is shown. Pure, so the
 * browser and the API convert the same way.
 *
 * `usd` is the pair-prices route's map: pair address -> USD price, null when unavailable.
 */

import { zeroAddress } from 'viem'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { nativePair, pairByAddress } from '@/config/launchpadStocks'

const WEI = 10n ** 18n

/** A pair's USD price from the pair-prices map, null when unavailable. */
export const pairUsd = (pair, usd) => (pair ? (usd?.[pair.usdKey ?? pair.address] ?? null) : null)

/** Wei per whole unit of the pair (one share, one MON), or null when a price is missing. */
export function weiPerUnit(pair, usd) {
  if (!pair) return null
  if (pair.kind === 'eth') return WEI
  const stock = pairUsd(pair, usd)
  const eth = usd?.[zeroAddress]
  if (!(stock > 0) || !(eth > 0)) return null
  return BigInt(Math.round((stock / eth) * 1e18))
}

/**
 * Pair base units in wei: a trade's amount, or a price in pair base units per whole token.
 * Null when the stock or ETH price is missing.
 */
export function toWei(amount, pair, usd) {
  if (amount == null) return null
  if (pair?.kind === 'eth') return BigInt(amount)
  const rate = weiPerUnit(pair, usd)
  return rate == null ? null : (BigInt(amount) * rate) / 10n ** BigInt(pair.decimals)
}

/** A price in whole pair units per whole token, scaled by 1e18 (protocol.js priceFromSqrt), in wei. */
export function priceToWei(priceX18, pair, usd) {
  if (priceX18 == null) return null
  if (pair?.kind === 'eth') return BigInt(priceX18)
  const rate = weiPerUnit(pair, usd)
  return rate == null ? null : (BigInt(priceX18) * rate) / WEI
}

/** Wei in pair base units: an ETH opening value restated in shares or the chain's gas coin. Null without a price. */
export function fromWei(wei, pair, usd) {
  if (pair?.kind === 'eth') return BigInt(wei)
  const rate = weiPerUnit(pair, usd)
  return rate == null || rate === 0n ? null : (BigInt(wei) * 10n ** BigInt(pair.decimals)) / rate
}

/**
 * The listed pair a launch trades against on one chain, from its params (stored or deserialized).
 * Coins from factories before v9 carry no pairs and trade each chain's gas coin.
 */
export function launchPair(launch, chainKey) {
  const params = launch?.params
  if (!params?.quotes) return nativePair(chainKey)
  const selector = String(LAUNCH_CHAINS[chainKey].selector)
  const i = params.chainSelectors.findIndex((item) => String(item) === selector)
  return i < 0 ? null : pairByAddress(params.quotes[i], chainKey)
}

/** One chain's opening value, in its pair's base units: the whole supply's value at the opening price. */
export function launchOpeningValue(launch, chainKey) {
  const params = launch?.params
  if (!params?.openingValues) return BigInt(launch.openingValueWei)
  const selector = String(LAUNCH_CHAINS[chainKey].selector)
  const i = params.chainSelectors.findIndex((item) => String(item) === selector)
  return i < 0 ? BigInt(launch.openingValueWei) : BigInt(params.openingValues[i])
}

/**
 * Pair base units in wei at a market's own rate, its ETH price over its pair price (both per whole
 * token, the pair's at 18 decimals): no fetch needed.
 */
export function atMarketRate(amount, market) {
  if (market?.pair?.kind === 'eth') return BigInt(amount)
  if (market?.price == null || !market.pairPrice) return null
  return (BigInt(amount) * market.price * WEI) / (market.pairPrice * 10n ** BigInt(market.pair.decimals))
}
