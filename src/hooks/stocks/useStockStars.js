'use client'

/**
 * @file hooks/stocks/useStockStars.js
 * @description The stocks the visitor starred, by underlying ticker.
 *
 * Signed in, stars live with the wallet (/api/v1/stocks/stars) and follow it across devices.
 * Signed out, they live in this browser, and are added to the wallet's own the first time it
 * signs in here, then cleared locally. A star toggles at once and rolls back if saving fails.
 */

import { useCallback, useEffect, useState } from 'react'
import { toast } from '@/components/NextToast'

const STORAGE_KEY = `${process.env.NEXT_PUBLIC_LOCALSTORAGE_PREFIX || ''}stock_stars`

const readLocal = () => {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : []
  } catch {
    return []
  }
}

const writeLocal = (tickers) => {
  try {
    if (tickers.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(tickers))
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Storage blocked (private window): stars still work for this visit
  }
}

/**
 * @param {{session: string|null, request: Function}} stocksSession From useStocksSession.
 * @returns {{stars: Set<string>, isStarred: (ticker: string) => boolean, toggle: (ticker: string) => void}}
 */
export function useStockStars({ session, request }) {
  const [stars, setStars] = useState(() => new Set())

  useEffect(() => {
    let live = true
    const load = async () => {
      if (!session) {
        setStars(new Set(readLocal()))
        return
      }
      try {
        const local = readLocal()
        const { stars: saved } = local.length
          ? await request('/api/v1/stocks/stars', { method: 'POST', body: JSON.stringify({ merge: local }) })
          : await request('/api/v1/stocks/stars')
        if (local.length) writeLocal([])
        if (live) setStars(new Set(saved))
      } catch {
        // Unreachable for now: show what this browser has rather than nothing
        if (live) setStars(new Set(readLocal()))
      }
    }
    load()
    return () => {
      live = false
    }
  }, [session, request])

  const toggle = useCallback(
    (ticker) => {
      const starred = !stars.has(ticker)
      const next = new Set(stars)
      if (starred) next.add(ticker)
      else next.delete(ticker)
      const previous = stars
      setStars(next)
      if (!session) {
        writeLocal([...next])
        return
      }
      request('/api/v1/stocks/stars', { method: 'POST', body: JSON.stringify({ ticker, starred }) })
        .then(({ stars: saved }) => setStars(new Set(saved)))
        .catch((error) => {
          setStars(previous)
          toast(error.message || 'Could not save that star', 'error')
        })
    },
    [stars, session, request],
  )

  return { stars, isStarred: (ticker) => stars.has(ticker), toggle }
}
