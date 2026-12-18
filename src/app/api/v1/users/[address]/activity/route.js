/**
 * @file api/v1/users/[address]/activity/route.js
 * @description A wallet's onchain social activity over the last year, day by day: posts,
 * comments, reposts and likes given. Feeds the profile heatmap (lib/activityHeatmap.js).
 */

import { NextResponse } from 'next/server'
import { isWalletAddress } from '@/lib/address'
import { getActivityHeatmap } from '@/lib/activityHeatmap'

export const runtime = 'nodejs'

export async function GET(request, { params }) {
  const { address } = await params
  if (!isWalletAddress(address)) {
    return NextResponse.json({ success: false, error: 'Invalid wallet address' }, { status: 400 })
  }

  try {
    const data = await getActivityHeatmap(address)
    return NextResponse.json(
      { success: true, data },
      { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600' } }
    )
  } catch (error) {
    console.error('[PROFILE_ACTIVITY_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'Could not read activity' }, { status: 500 })
  }
}
