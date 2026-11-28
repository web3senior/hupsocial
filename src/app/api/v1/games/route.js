/**
 * @file app/api/v1/games/route.js
 * @description The /games hub's numbers: each mini game's top score and player count. Public.
 */

import { NextResponse } from 'next/server'
import { readHubStats } from '@/lib/games/scores'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    return NextResponse.json({ success: true, stats: await readHubStats() }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[GAMES_HUB_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'Games could not be loaded' }, { status: 500 })
  }
}
