'use client'

import useSWR from 'swr'
import { LAUNCH_CHAIN_KEYS } from '@/config/launchpadChains'
import { readBalances, readChainMarket } from '@/lib/launchpad/market'
import { launchPair, priceToWei } from '@/lib/launchpad/pairs'

const fetchData = (url) =>
  fetch(url)
    .then((response) => response.json())
    .then((json) => (json?.success ? json.data : null))

/** USD prices of every pair a coin can trade against, keyed by address (api/v1/launchpad/pair-prices). */
export function usePairPrices() {
  return useSWR('/api/v1/launchpad/pair-prices', fetchData, { refreshInterval: 60_000 })
}

/**
 * Live price, supply in use and opening time on every launch chain. Each market carries its
 * `pair`, `pairPrice` in whole pair units per whole token at 18 decimals, and `price` in wei per whole token:
 * the same figure on an ETH pair, a stock pair's converted at today's prices (null until those
 * load), so every chain compares, charts and graduates in one unit.
 */
export function useMarkets(launch) {
  const { data: usd } = usePairPrices()
  const swr = useSWR(
    launch?.token ? ['markets', launch.token] : null,
    async () =>
      Object.fromEntries(
        await Promise.all(
          LAUNCH_CHAIN_KEYS.map(async (key) => {
            const pair = launchPair(launch, key)
            if (!pair) return [key, { key, error: 'pairs with an asset Hup does not list' }]
            const market = await readChainMarket(key, launch.token, pair.address, pair.decimals, launch.factory).catch((error) => ({ key, error: error.shortMessage || error.message }))
            return [key, { ...market, pair }]
          }),
        ),
      ),
    { refreshInterval: 15_000 },
  )
  const data = swr.data
    ? Object.fromEntries(
        Object.entries(swr.data).map(([key, market]) =>
          market.launched ? [key, { ...market, pairPrice: market.price, price: priceToWei(market.price, market.pair, usd) }] : [key, market],
        ),
      )
    : swr.data
  return { ...swr, data }
}

/** The connected wallet's ETH, coin and pair on every launch chain (`pair` is `eth` on an ETH pair). */
export function useBalances(launch, account) {
  return useSWR(
    launch?.token && account ? ['balances', launch.token, account] : null,
    async () =>
      Object.fromEntries(
        await Promise.all(
          LAUNCH_CHAIN_KEYS.map(async (key) => {
            const pair = launchPair(launch, key)
            const empty = { eth: 0n, balance: 0n, pair: 0n }
            // A read that failed still counts as nothing held, but says so: totals across chains flag it
            return [key, pair ? await readBalances(key, launch.token, account, pair.address).catch(() => ({ ...empty, failed: true })) : empty]
          }),
        ),
      ),
    { refreshInterval: 15_000 },
  )
}
