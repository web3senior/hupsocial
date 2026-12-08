'use client'

/**
 * @file hooks/useHupIsland.js
 * @description What Hup Island reads from Hup's server:
 *   useIslandWorld()          every sold plot: owner, name and layout, plus the decor models used
 *   useIslandInventory(addr)  a wallet's plots and decor, and the decor market
 *   useIslandTheme()          the season or holiday the island shows (config/islandThemes.js), or null
 *   useIslandAds(addr)        the beach billboard: this week's ad, the weekly price, taken weeks
 */

import { useState } from 'react'
import useSWR from 'swr'

const fetcher = async (url) => {
  const response = await fetch(url, { cache: 'no-store' })
  const result = await response.json().catch(() => null)
  if (!result?.success) throw new Error(result?.error || 'Could not load the island')
  return result.data
}

export function useIslandWorld() {
  const { data, error, mutate } = useSWR('/api/v1/islands/world', fetcher, { refreshInterval: 15000, revalidateOnFocus: true })
  return { world: data ?? { plots: [], items: [] }, loaded: Boolean(data), error, refresh: mutate }
}

export function useIslandInventory(address) {
  const { data, error, mutate } = useSWR(address ? `/api/v1/islands/inventory?address=${encodeURIComponent(address)}` : '/api/v1/islands/inventory', fetcher)
  return { inventory: data ?? { plots: [] }, loaded: Boolean(data), error, refresh: mutate }
}

/**
 * The theme the island shows: the one running now (it comes with the world), or the one a preview
 * link names (/islands?theme=<id>), whatever its dates, so the admin can see it before it starts.
 */
export function useIslandTheme() {
  const { world } = useIslandWorld()
  const [preview] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('theme')))
  const { data } = useSWR(preview ? `/api/v1/islands/theme?id=${encodeURIComponent(preview)}` : null, fetcher)
  return preview ? (data ?? null) : (world.theme ?? null)
}

/** The beach billboard (lib/islandAds.js), with `address`'s own ads when given. */
export function useIslandAds(address) {
  const key = address ? `/api/v1/islands/ads?wallet=${encodeURIComponent(address.toLowerCase())}` : '/api/v1/islands/ads'
  const { data, error, mutate } = useSWR(key, fetcher, { refreshInterval: 60_000 })
  return { board: data ?? null, error, refresh: mutate }
}
