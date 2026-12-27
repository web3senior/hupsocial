'use client'

/**
 * @file hooks/useSpots.js
 * @description Paid spots in a Featured row, in the browser: whether they are on sale, what one costs, and
 * payments that were left halfway. components/SpotSheet.jsx is the window that sells one.
 */

import { useEffect, useEffectEvent } from 'react'
import useSWR from 'swr'
import { toast } from '@/components/NextToast'
import { SPOT } from '@/config/spots'
import { stocksRequest } from '@/hooks/stocks/useStocksSession'
import { createCoinOrders } from '@/lib/coinOrders'

const NO_PRICES = {}
const dayFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

/** What a spot costs, "$5". */
export const SPOT_PRICE = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(SPOT.priceUsd)

/** The last day of a spot, from unix seconds. */
export const spotDay = (seconds) => dayFormat.format(new Date(seconds * 1000))

/**
 * One kind of spot, for the hooks and the window here.
 * @param {Object} kind
 * @param {string} kind.url Its route: GET the offer, POST for a quote, and /confirm under it.
 * @param {string} kind.storageKey Where this browser keeps payments that Hup has not seen yet.
 */
export const createSpots = ({ url, storageKey }) => ({ url, orders: createCoinOrders({ storageKey, confirmUrl: `${url}/confirm` }) })

/**
 * Whether spots are on sale, and what each coin that pays for one is worth, by network id.
 * @param {ReturnType<typeof createSpots> | null} spots Null asks nothing.
 * @returns {{ isOpen: boolean, isShut: boolean, prices: Object<string, number> }} Neither open nor shut while
 *   that is not known yet.
 */
export const useSpotOffer = (spots) => useCoinOffer(spots && spots.url)

/** The same for anything that is paid with a coin (lib/coinShop.js), by the address of its offer. */
export function useCoinOffer(offerUrl) {
  const { data } = useSWR(offerUrl, (url) => stocksRequest(url), { revalidateOnFocus: false })
  const prices = data?.prices ?? NO_PRICES
  // Without a price there is no coin to pay with
  const isOpen = Boolean(data?.isOpen) && Object.values(prices).some(Boolean)
  return { isOpen, isShut: Boolean(data) && !isOpen, prices }
}

/**
 * Finishes payments that an earlier visit made and left before Hup had seen them.
 * @param {ReturnType<typeof createCoinOrders>} orders
 * @param {(data: Object) => string} say What such a payment brought.
 * @param {() => void} onBought
 */
export function useUnfinishedOrders(orders, say, onBought) {
  const finish = useEffectEvent(async () => {
    const results = await orders.resume()
    for (const { data, error } of results) toast(data ? `Your earlier payment went through. ${say(data)}` : error, data ? 'success' : 'error')
    if (results.some(({ data }) => data)) onBought()
  })
  useEffect(() => {
    finish()
  }, [])
}

/** The same for spots. */
export const useUnfinishedSpots = (spots, onBought) => useUnfinishedOrders(spots.orders, ({ featuredUntil }) => `Featured until ${spotDay(featuredUntil)}.`, onBought)
