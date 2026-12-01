'use client'

/**
 * @file hooks/useHupIsland.js
 * @description What Hup Island reads from Hup's server:
 *   useIslandWorld()          every sold plot: owner, name and layout, plus the decor models used
 *   useIslandInventory(addr)  a wallet's plots and decor, and the decor market
 */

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
