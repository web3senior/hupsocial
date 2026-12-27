'use client'

import { useQuery } from '@tanstack/react-query'

async function fetchActivity(address) {
  const response = await fetch(`/api/v1/users/${encodeURIComponent(address)}/activity`)
  const body = await response.json().catch(() => null)
  if (!response.ok || !body?.success) throw new Error(body?.error || 'Could not load activity')
  return body.data
}

/** What a list of kinds comes to: posts, comments, reposts and likes together. */
export const activityTotal = ({ posts, comments, reposts, likes }) => posts + comments + reposts + likes

/**
 * A wallet's year of onchain activity, read once however many places show it.
 * @param {string} address
 */
export function useProfileActivity(address) {
  return useQuery({
    queryKey: ['profile-activity', address?.toLowerCase()],
    queryFn: () => fetchActivity(address),
    enabled: Boolean(address),
    staleTime: 5 * 60_000,
  })
}
