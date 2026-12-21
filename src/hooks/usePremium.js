'use client'

// The connected wallet's premium standing and the price list, from /api/v1/premium. One request
// serves both because the pricing page needs them together and the perk gates need only the
// first. SWR dedupes the two callers onto one fetch.

import useSWR from 'swr'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { PLAN_MONTHLY, PLAN_YEARLY } from '@/lib/premium'

const ENDPOINT = '/api/v1/premium'

const fetchPremium = async (address) => {
  const url = address ? `${ENDPOINT}?address=${encodeURIComponent(address)}` : ENDPOINT
  const response = await fetch(url)
  if (!response.ok) return null

  const body = await response.json()
  return body?.data ?? null
}

/**
 * @param {string|null} [addressOverride] A wallet other than the connected one, for viewing
 *   someone else's standing. Omit for "me".
 */
export function usePremium(addressOverride) {
  const { address: connected } = useActiveWallet()
  const address = addressOverride ?? connected ?? null

  const { data, error, isLoading, mutate } = useSWR(['premium', address ?? 'anon'], () => fetchPremium(address), {
    revalidateOnFocus: false,
    // A subscription changes on the minute scale at most, and only by the viewer's own hand.
    // The checkout refreshes this directly rather than waiting for a poll.
    refreshInterval: 0,
  })

  const status = data?.status ?? null

  return {
    /** False while loading, so a gate never flashes a perk the wallet has not paid for. */
    isPremium: Boolean(status?.premium),
    expiresAt: status?.expiresAt ?? null,
    /** Premium given by the Hup team, with no expiry. The panel says so instead of a date. */
    complimentary: Boolean(status?.complimentary),
    chains: status?.chains ?? [],
    /** The dollar price list: `{ planId, duration, priceUsd, enabled }`. */
    plans: data?.plans ?? [],
    /** Native coin USD price by network id, for every chain whose coin pays. */
    prices: data?.prices ?? {},
    /** Network ids whose own coin pays for premium. */
    paymentChainIds: data?.meta?.chains ?? [],
    purchases: data?.purchases ?? [],
    /** A current subscriber with a handle, for "get Premium like @…" copy. Null when none. */
    spotlight: data?.spotlight ?? null,
    /** False when this deployment has no treasury or nothing on sale. */
    live: Boolean(data?.live),
    unavailable: !data && (Boolean(error) || data === null),
    isLoading,
    refresh: mutate,
  }
}

/**
 * The monthly and yearly rows out of the price list, each null when it is not on sale.
 * @param {object[]} plans
 */
export const sellingPlans = (plans) => {
  const rows = (plans ?? []).filter((plan) => plan.enabled)

  return {
    monthly: rows.find((plan) => plan.planId === PLAN_MONTHLY) ?? null,
    yearly: rows.find((plan) => plan.planId === PLAN_YEARLY) ?? null,
  }
}

export default usePremium
