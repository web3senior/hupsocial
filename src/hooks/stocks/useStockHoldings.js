'use client'

/**
 * @file hooks/stocks/useStockHoldings.js
 * @description What the connected wallet holds of every listed stock, on every issuer's chain.
 *
 * One balanceOf per token listing, sent as one multicall per chain (wagmi groups the reads by
 * chain). Balances are raw token units: the issuers keep them fixed through corporate actions and
 * move a multiplier instead, so shares = units x multiplier, while the token's market price
 * already includes the multiplier, so value = units x price.
 */

import { useMemo } from 'react'
import { useReadContracts } from 'wagmi'
import { erc20Abi, formatUnits } from 'viem'

// Balances move when the owner trades, which this page also triggers; a minute keeps them fresh
const REFRESH_MS = 60_000

/**
 * @param {object[]|null} stocks Market rows, each with `listings`.
 * @param {string|null} account The connected wallet.
 * @returns {{holdings: Map<string, {shares: number, usd: number, byIssuer: object}>, loading: boolean}}
 */
export function useStockHoldings(stocks, account) {
  const listings = useMemo(() => (stocks ?? []).flatMap((stock) => stock.listings.map((listing) => ({ ticker: stock.ticker, listing }))), [stocks])

  const { data, isLoading } = useReadContracts({
    contracts: listings.map(({ listing }) => ({
      address: listing.address,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [account],
      chainId: listing.chainId,
    })),
    allowFailure: true,
    query: { enabled: Boolean(account) && listings.length > 0, refetchInterval: REFRESH_MS },
  })

  const holdings = useMemo(() => {
    const byTicker = new Map()
    if (!data) return byTicker
    listings.forEach(({ ticker, listing }, index) => {
      const raw = data[index]?.status === 'success' ? data[index].result : 0n
      if (!raw) return
      const units = Number(formatUnits(raw, listing.decimals))
      const row = byTicker.get(ticker) ?? { shares: 0, usd: 0, byIssuer: {} }
      const shares = units * (listing.multiplier || 1)
      const usd = listing.price ? units * listing.price : 0
      row.shares += shares
      row.usd += usd
      row.byIssuer[listing.issuer] = { units, shares, usd, raw: raw.toString() }
      byTicker.set(ticker, row)
    })
    return byTicker
  }, [data, listings])

  return { holdings, loading: Boolean(account) && isLoading }
}
