/**
 * @file lib/stocks/holdings.js
 * @description What a basket holds right now: the owner's onchain balances of the basket's
 * tokens, valued at market, plus its cash ledger capped at the stablecoin the wallet really has.
 * Server-only.
 *
 * Balances are raw `balanceOf` — both issuers keep it fixed through corporate actions and move a
 * separate multiplier instead (ERC-8056), and the market price of a token already includes that
 * multiplier, so raw units times price is the value. Share-equivalent counts for display apply
 * the multiplier once, here.
 */

import { erc20Abi, formatUnits, getAddress } from 'viem'
import { getServerPublicClient } from '@/lib/serverPublicClient'
import { issuerFor } from '@/config/stocks'
import { universeByAddress } from '@/lib/stocks/universe'
import { currentWeights, measureDrift } from '@/lib/stocks/basket'

const readBalance = async (client, token, owner) => {
  try {
    return await client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [owner] })
  } catch {
    return null
  }
}

/**
 * Holdings and drift for one basket row (as serialized by lib/stocks/baskets.js).
 * @returns {Promise<{holdings: object[], cashUsd: number, walletCashUsd: number|null, totalUsd: number, drift: object, stale: boolean}>}
 */
export const readHoldings = async (basket) => {
  const issuer = issuerFor(basket.issuer)
  const client = getServerPublicClient(issuer.chainId)
  const universe = await universeByAddress(basket.issuer)
  const owner = getAddress(basket.owner)

  const addresses = [...new Set(basket.targets.weights.map((weight) => weight.address))]
  const [balances, cashRaw] = client
    ? await Promise.all([Promise.all(addresses.map((address) => readBalance(client, address, owner))), readBalance(client, issuer.cash.address, owner)])
    : [addresses.map(() => null), null]

  const holdings = addresses.map((address, index) => {
    const stock = universe.get(address)
    const raw = balances[index]
    const units = raw === null || !stock ? 0 : Number(formatUnits(raw, stock.decimals))
    return {
      address,
      ticker: stock?.ticker ?? '?',
      name: stock?.name ?? 'No longer tradable',
      symbol: stock?.symbol ?? '',
      logo: stock?.logo ?? null,
      decimals: stock?.decimals ?? 18,
      price: stock?.price ?? null,
      units,
      raw: raw === null ? null : raw.toString(),
      shares: stock ? units * stock.multiplier : 0,
      valueUsd: stock?.price ? units * stock.price : 0,
      tradable: Boolean(stock),
    }
  })

  // The cash token is a dollar stablecoin; its wallet balance caps the ledger, never raises it
  const walletCashUsd = cashRaw === null ? null : Number(formatUnits(cashRaw, issuer.cash.decimals))
  const cashUsd = walletCashUsd === null ? basket.cashUsd : Math.min(basket.cashUsd, walletCashUsd)

  const { weights, totalUsd } = currentWeights(holdings, cashUsd)
  const drift = measureDrift(basket.targets.weights, weights, { capBps: basket.brief.capBps, bandBps: basket.brief.bandBps })
  return {
    holdings,
    cashUsd,
    walletCashUsd,
    totalUsd,
    drift,
    // A balance that couldn't be read makes every weight wrong; the page says so instead of acting
    stale: balances.some((balance) => balance === null),
  }
}
