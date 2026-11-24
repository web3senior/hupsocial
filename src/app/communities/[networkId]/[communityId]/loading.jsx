'use client'

import { useParams } from 'next/navigation'
import RouteLoading from '@/app/loading'
import { lookupCommunity } from '@/lib/communityDirectory'
import CommunityDetails from './_components/CommunityDetails'

/**
 * Shown for the server roundtrip into a community. A community this session has already shown
 * (a directory tile, an earlier visit) renders its real page from that row, the way a cached post
 * or profile does; one it has never seen keeps the spinner until the server answers.
 */
export default function Loading() {
  const params = useParams()
  const cached = lookupCommunity(params?.networkId, params?.communityId)

  if (!cached) return <RouteLoading containerWidth="small" />

  return <CommunityDetails networkId={params.networkId} communityId={params.communityId} initialCommunity={cached} />
}
