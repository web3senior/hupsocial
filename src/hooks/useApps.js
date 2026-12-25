'use client'

/**
 * @file hooks/useApps.js
 * @description Everything the browser reads about apps (rules in lib/apps.js). Each answer has one
 * key, so the Apps page, the composer's picker and every post that embeds an app share it.
 */

import { useCallback } from 'react'
import useSWR, { useSWRConfig } from 'swr'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { stocksRequest } from '@/hooks/stocks/useStocksSession'
import { useClientMounted } from '@/hooks/useClientMount'
import { miniAppUrl } from '@/lib/apps'

const APPS_URL = '/api/v1/apps'
const NONE = []
const NO_PRICES = {}

const readDirectory = async (url) => {
  const response = await fetch(url)
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) throw new Error(json?.error || 'Apps failed to load')
  return { apps: json.data, categories: json.meta.categories, networks: json.meta.networks }
}

/**
 * The connected wallet, lowercase, or null. Null on the first render as well: the browser can know
 * its wallet before React has taken over a page the server drew without one.
 */
export function useAppsWallet() {
  const { address, isConnected } = useEvmWallet()
  const mounted = useClientMounted()
  return mounted && isConnected && address ? address.toLowerCase() : null
}

/**
 * The directory: `apps` best first, and the `categories` and `networks` to file one under.
 * @param {object} [initial] What the server already read for this page.
 */
export function useAppsDirectory(initial) {
  const { data, error, isLoading } = useSWR(APPS_URL, readDirectory, { fallbackData: initial, revalidateOnFocus: false })
  return { apps: data?.apps ?? NONE, categories: data?.categories ?? NONE, networks: data?.networks ?? NONE, error: data ? null : error, isLoading: isLoading && !data }
}

/**
 * What a wallet has listed, and the review queue when it is a reviewer's.
 * @param {string|null} wallet
 */
export function useMyApps(wallet) {
  const { data, isLoading } = useSWR(wallet ? `${APPS_URL}/mine?wallet=${wallet}` : null, (url) => stocksRequest(url), { revalidateOnFocus: false })
  return { apps: data?.apps ?? NONE, canReview: Boolean(data?.canReview), waiting: data?.review?.waiting ?? NONE, hidden: data?.review?.hidden ?? NONE, isLoading }
}

/** Whether paid spots in the Featured row are on sale, and what each coin that pays is worth, by network id. */
export function useFeatureOffer() {
  const { data } = useSWR(`${APPS_URL}/feature`, (url) => stocksRequest(url), { revalidateOnFocus: false })
  return { isOpen: Boolean(data?.isOpen), prices: data?.prices ?? NO_PRICES }
}

/**
 * The app a post embeds, once it is known to be up and reviewed.
 * @param {{appId: number|string, chainId?: number|string}|null|undefined} reference
 */
export function useMiniApp(reference) {
  return useSWR(miniAppUrl(reference), (url) => stocksRequest(url), {
    // A 4xx is a verdict: the app is hidden, removed or was never approved, and asking again
    // doesn't change that. Only server faults are worth a second look.
    shouldRetryOnError: (error) => !(error?.status >= 400 && error?.status < 500),
    errorRetryCount: 2,
    // A listing is near-static and a feed can mount a dozen of these
    revalidateOnFocus: false,
  })
}

/** Reads every loaded answer about apps again; call it after changing one. */
export function useAppsRefresh() {
  const { mutate } = useSWRConfig()
  return useCallback(() => mutate((key) => typeof key === 'string' && key.startsWith(APPS_URL)), [mutate])
}
