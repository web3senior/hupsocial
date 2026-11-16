'use client'

/**
 * @file hooks/stocks/useStockFee.js
 * @description Hup's stock trading fee on one chain, as its HupStockRouter has it set (changed on
 * /admin → Stocks). For wording like "Hup charges 0.25% per trade"; quotes carry their own fee.
 * Shows config's default until the reading arrives, and if it can't be had.
 */

import useSWR from 'swr'
import { STOCK_TRADE_FEE } from '@/config/stocks'

const fetchFees = async () => {
  const response = await fetch('/api/v1/stocks/fees')
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) throw new Error('Fee unavailable')
  return json.data.fees
}

/** @returns {{bps: number, recipient: string, live: boolean}} */
export function useStockFee(chainId) {
  const { data } = useSWR('stock-router-fees', fetchFees, { revalidateOnFocus: false, dedupingInterval: 60_000 })
  const fee = data?.[chainId]
  return fee ? { bps: fee.bps, recipient: fee.recipient, live: fee.live } : { bps: STOCK_TRADE_FEE.bps, recipient: STOCK_TRADE_FEE.recipient, live: false }
}
