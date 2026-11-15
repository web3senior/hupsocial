'use client'

import useSWR from 'swr'
import { fetchRadioDial, fetchRadioStation } from '@/lib/radio/client'
import { useRadioStore } from '@/stores/useRadioStore'

/**
 * The dial: held frequencies, the yearly price, and `owner`'s own stations.
 * @param {string|null|undefined} owner
 */
export function useRadioDial(owner) {
  const revision = useRadioStore((state) => state.revision)
  const { data, error, isLoading, mutate } = useSWR(['radio-dial', owner?.toLowerCase() ?? null, revision], () => fetchRadioDial(owner), {
    revalidateOnFocus: false,
    refreshInterval: 60_000,
  })
  return { dial: data ?? null, error, isLoading, refresh: mutate }
}

/**
 * One frequency: station, playlist, tips, and the client's clock offset from the server at the
 * moment it answered, so a broadcast position computed from it matches every other listener.
 * @param {number|null} freq Null to fetch nothing.
 */
export function useRadioStation(freq) {
  const revision = useRadioStore((state) => state.revision)
  const { data, error, isLoading, mutate } = useSWR(
    freq ? ['radio-station', freq, revision] : null,
    async () => {
      const result = await fetchRadioStation(freq)
      return { ...result, clockOffsetMs: result.serverNowMs - Date.now() }
    },
    { revalidateOnFocus: false, refreshInterval: 60_000, keepPreviousData: false },
  )
  return { data: data ?? null, error, isLoading, refresh: mutate }
}
