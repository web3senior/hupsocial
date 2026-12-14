'use client'

/**
 * @file components/island/useCoinPrice.js
 * @description Dollar prices shown in the coin island purchases are paid in (usePayChain's pick, LYX
 * until someone picks), at its price of the moment (api/v1/islands/coin-price). Prices are set in
 * dollars (the configs' `priceUsd`); this only changes how they read. The amount paid is fixed by
 * the quote when buying, so what's shown here can differ from it by a hair.
 */

import useSWR from 'swr'
import usePayChain from './usePayChain'

const getJson = async (url) => {
  const response = await fetch(url)
  const result = await response.json().catch(() => null)
  if (!result?.success) throw new Error(result?.error || 'No price')
  return result.data
}

// Three significant figures: 1.95 LYX, 0.000312 ETH, 1,240 LYX
const amount = new Intl.NumberFormat('en', { maximumSignificantDigits: 3 })
const dollars = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })

/**
 * How to show a dollar price in the pay coin: `format(usd)` gives '1.95 LYX', or the dollar price
 * ('$1.00') while the coin's price loads or when it can't be had.
 * @returns {{ format: (usd: number) => string, symbol: string, ready: boolean }}
 */
export default function useCoinPrice() {
  const { chain } = usePayChain()
  const symbol = chain?.nativeCurrency?.symbol ?? 'LYX'
  const { data } = useSWR(chain ? `/api/v1/islands/coin-price?chainId=${chain.id}` : null, getJson, { refreshInterval: 60_000, keepPreviousData: false, shouldRetryOnError: false })
  const usd = data?.chainId === chain?.id ? data.usd : null
  const format = (priceUsd) => (usd ? `${amount.format(priceUsd / usd)} ${symbol}` : dollars.format(priceUsd))
  return { format, symbol, ready: Boolean(usd) }
}
