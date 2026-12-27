import { NextResponse } from 'next/server'
import { isWalletAddress, normalizeAddress } from '@/lib/address'
import { readAchievementSummary } from '@/lib/achievementsServer'
import { readAchievementProgress } from '@/lib/achievementProgress'

export const runtime = 'nodejs'

/** What a wallet has earned; `?progress=1` adds how far it is toward the counted ones it has not. */
export async function GET(request, { params }) {
  try {
    const { address } = await params
    if (!isWalletAddress(address)) return NextResponse.json({ success: false, error: 'Invalid wallet address' }, { status: 400 })
    const wallet = normalizeAddress(address)
    const data = await readAchievementSummary(wallet)
    if (request && new URL(request.url).searchParams.get('progress') === '1') {
      // A wallet whose achievements are hidden earns none meanwhile, so there is no progress to show
      data.progress = data.hidden ? {} : await readAchievementProgress(wallet, data.earned.map((row) => row.id))
    }
    return NextResponse.json({ success: true, data }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[USER_ACHIEVEMENTS_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'Failed to load achievements', details: process.env.NODE_ENV === 'production' ? undefined : error.message }, { status: 500 })
  }
}
