'use client'

import useSWR from 'swr'

export const fetchData = async (url) => {
  const response = await fetch(url)
  const body = await response.json().catch(() => null)
  if (!body?.success) throw new Error(body?.error || 'Could not load')
  return body.data
}

export function useLaunches({ limit = 24, creator, sort, chain } = {}) {
  const query = new URLSearchParams({ limit: String(limit), ...(creator ? { creator } : {}), ...(sort ? { sort } : {}), ...(chain ? { chain } : {}) })
  return useSWR(`/api/v1/launchpad?${query}`, fetchData, { refreshInterval: 30_000 })
}

export function useLaunch(token) {
  return useSWR(token ? `/api/v1/launchpad/${token}` : null, fetchData, { refreshInterval: 20_000 })
}

export function useChartTrades(token) {
  return useSWR(token ? `/api/v1/launchpad/${token}/chart` : null, fetchData, { refreshInterval: 20_000, keepPreviousData: true })
}

/** The CCIP transfers a wallet sent or received in one coin through Hup, so bridged coins keep their cost. */
export function useTransfers(token, account) {
  return useSWR(token && account ? `/api/v1/launchpad/transfers?token=${token}&account=${account}&limit=100` : null, fetchData, { refreshInterval: 15_000, keepPreviousData: true })
}

export function useStats() {
  return useSWR('/api/v1/launchpad/stats', fetchData, { refreshInterval: 60_000 })
}

/** Public follower count; follow writes revalidate this key immediately. */
export function useCoinFollowers(token) {
  return useSWR(token ? `/api/v1/launchpad/${token}/follow` : null, fetchData, { refreshInterval: 30_000 })
}

/** Holders across chains; each poll also catches the server's Transfer replay up (lib/launchpad/holders.js). */
export function useHolders(token, { limit = 50, offset = 0 } = {}) {
  return useSWR(token ? `/api/v1/launchpad/${token}/holders?limit=${limit}&offset=${offset}` : null, fetchData, { refreshInterval: 30_000, keepPreviousData: true })
}
