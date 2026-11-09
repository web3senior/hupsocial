'use client'

import { setListedStocks } from '@/config/launchpadStocks'

/**
 * Hands the listed stocks, read on the server, to the shared pair registry before anything below
 * renders, so a stock-paired coin is never shown as unlisted while a list loads.
 */
export default function PairRegistry({ stocks, children }) {
  setListedStocks(stocks)
  return children
}
