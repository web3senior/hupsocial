/**
 * @file config/launchpadStocks.js
 * @description What a coin can pair with on each launch chain: the chain's gas coin (ETH, or MON,
 * BNB, AVAX where that is the native coin), or a tokenized stock.
 * The pair is chosen per chain, since most stocks exist on one chain only.
 *
 * Stocks are listed by the admin (/admin/launchpad), stored in the launchpad_pairs table, and handed
 * to this registry before anything reads it: the launchpad layout and the vault pages load them on
 * the server and pass them in (components/launchpad/PairRegistry), and API routes call
 * lib/launchpad/pairList.js loadListedStocks. A listed stock is an issuer's own token whose balance
 * never moves on its own: a rebasing token under a locked Uniswap position breaks it.
 *
 * A disabled stock is offered to no new launch, but stays here so coins already paired with it keep
 * resolving it. Any ERC20 is accepted onchain; Hup lists and trades only the pairs named here.
 */

import { zeroAddress } from 'viem'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'

export const ETH_PAIR = {
  address: zeroAddress,
  kind: 'eth',
  symbol: 'ETH',
  name: 'Ether',
  decimals: 18,
  // DefiLlama's key for its USD price (lib/prices.js)
  priceKey: 'coingecko:ethereum',
  // Where the pair-prices map keeps its USD price
  usdKey: zeroAddress,
}

// A chain whose gas coin is not ETH (MON, BNB, AVAX) pairs with that coin instead: the same zero
// address onchain, but its own symbol and USD price, converted to ETH like a stock
const nativePairs = Object.fromEntries(
  Object.values(LAUNCH_CHAINS)
    .filter((item) => item.chain.nativeCurrency.symbol !== 'ETH')
    .map((item) => [
      item.key,
      {
        address: zeroAddress,
        kind: 'native',
        symbol: item.chain.nativeCurrency.symbol,
        name: item.chain.nativeCurrency.name,
        decimals: item.chain.nativeCurrency.decimals,
        priceKey: item.nativePriceKey,
        usdKey: `native:${item.key}`,
      },
    ]),
)

/** One chain's gas coin as a pair: ETH, or that chain's own (MON on Monad). */
export const nativePair = (chainKey) => nativePairs[chainKey] ?? ETH_PAIR

/** Every non-ETH gas coin a launch chain pairs with, for the pair-prices feed. */
export const nativePairList = () => Object.values(nativePairs)

/** Whether a pair is its chain's gas coin, paid as transaction value rather than an ERC20. */
export const isNativePair = (pair) => pair?.address === zeroAddress

let listed = []

// The order stocks are offered in on every chain, by company: these first, any other after them
// alphabetically. The chain's gas coin always comes before all of them (pairsFor).
const COMPANY_ORDER = ['apple', 'nvidia', 'microsoft', 'alphabet', 'amazon']
const companyRank = (stock) => {
  const i = COMPANY_ORDER.indexOf(String(stock.company).trim().toLowerCase())
  return i < 0 ? COMPANY_ORDER.length : i
}

/** Sorts stocks into the order Hup shows them: by company rank, then company name, then symbol. */
export const compareStocks = (a, b) =>
  companyRank(a) - companyRank(b) || String(a.company).localeCompare(String(b.company)) || String(a.symbol).localeCompare(String(b.symbol))

/** Replaces the listed stocks with launchpad_pairs rows as lib/launchpad/pairList.js returns them. */
export function setListedStocks(stocks = []) {
  listed = stocks.map((stock) => ({ ...stock, kind: 'stock', address: stock.address })).sort(compareStocks)
}

/** Every listed stock, enabled or not; on one chain when `chainKey` is given. */
export const listedStocks = (chainKey) => (chainKey ? listed.filter((stock) => stock.chainKey === chainKey) : listed)

/** What a new launch can pair with on one chain: its gas coin and its enabled stocks. */
export const pairsFor = (chainKey) => [nativePair(chainKey), ...listedStocks(chainKey).filter((stock) => stock.enabled)]

/** Whether any chain offers a stock to new launches: the composer shows its pair picker only then. */
export const anyStockOffered = () => listed.some((stock) => stock.enabled)

/** The listed pair at an address on one chain, or null for an asset Hup does not list. */
export const pairByAddress = (address, chainKey) => {
  const target = String(address ?? zeroAddress).toLowerCase()
  if (target === zeroAddress) return nativePair(chainKey)
  return listed.find((stock) => stock.address.toLowerCase() === target) ?? null
}
