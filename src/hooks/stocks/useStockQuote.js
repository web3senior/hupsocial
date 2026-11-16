'use client'

/**
 * @file hooks/stocks/useStockQuote.js
 * @description A live quote for the trade being typed: re-quoted a moment after the amount stops
 * changing, and every 15 seconds while it sits, so what the ticket shows is what a trade would get.
 * A slower answer that arrives after a newer request is dropped.
 */

import { useEffect, useRef, useState } from 'react'
import { quoteSwap } from '@/lib/stocks/swap'

const DEBOUNCE_MS = 450
const REFRESH_MS = 15_000
// A quote needs a sender for the KyberSwap build; before a wallet connects, any fixed address shows the price
const PREVIEW_ADDRESS = '0x1111111111111111111111111111111111111111'

/**
 * @param {{chainId: number, fromToken: string, toToken: string, fromAmount: bigint|null, account: string|null, slippage: number}} input
 * @returns {{quote: object|null, loading: boolean, error: string|null, quotedAt: number|null}}
 */
export function useStockQuote({ chainId, fromToken, toToken, fromAmount, account, slippage }) {
  const [state, setState] = useState({ quote: null, loading: false, error: null, quotedAt: null })
  const requestRef = useRef(0)
  const amountKey = fromAmount ? fromAmount.toString() : ''

  useEffect(() => {
    if (!amountKey) {
      // Cleared amount: nothing to show, and any answer still in flight is stale
      requestRef.current += 1
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ quote: null, loading: false, error: null, quotedAt: null })
      return undefined
    }

    let timer
    // Set when this trade is no longer the one typed: a request still in flight then neither
    // writes its answer nor schedules another refresh, so no stale loop outlives the effect
    let cancelled = false
    const run = async () => {
      const id = ++requestRef.current
      setState((current) => ({ ...current, loading: true, error: null }))
      try {
        const quote = await quoteSwap({
          chainId,
          fromToken,
          toToken,
          fromAmount: amountKey,
          fromAddress: account || PREVIEW_ADDRESS,
          slippage,
        })
        if (!cancelled && id === requestRef.current) setState({ quote, loading: false, error: null, quotedAt: Date.now() })
      } catch (error) {
        if (!cancelled && id === requestRef.current)
          setState({ quote: null, loading: false, error: error.message || 'No price right now', quotedAt: null })
      }
      if (!cancelled) timer = setTimeout(run, REFRESH_MS)
    }
    timer = setTimeout(run, DEBOUNCE_MS)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [chainId, fromToken, toToken, amountKey, account, slippage])

  return state
}
