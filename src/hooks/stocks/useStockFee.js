/**
 * @file hooks/stocks/useStockFee.js
 * @description Hup's stock trading fee (config/stocks.js STOCK_TRADE_FEE), for wording like "Hup
 * charges 0.25% per trade"; quotes carry their own fee. The same on every chain: KyberSwap charges
 * it inside each swap.
 */

import { STOCK_TRADE_FEE } from '@/config/stocks'

/** @returns {{bps: number, recipient: string}} */
export function useStockFee() {
  return { bps: STOCK_TRADE_FEE.active ? STOCK_TRADE_FEE.bps : 0, recipient: STOCK_TRADE_FEE.recipient }
}
