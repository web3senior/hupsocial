'use client'

import useSWR from 'swr'
import { fetchData } from '@/hooks/launchpad/useLaunches'

/** The coins with a Hup vault of `kind` ('buyback' or 'staking'), optionally on one chain. */
export function useVaultCoins({ kind = 'buyback', chain } = {}) {
  const query = new URLSearchParams({ kind, ...(chain ? { chain } : {}) })
  return useSWR(`/api/v1/launchpad/vaults?${query}`, fetchData, { refreshInterval: 60_000, keepPreviousData: true })
}
