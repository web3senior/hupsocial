/**
 * @file app/api/v1/games/[game]/scores/route.js
 * @description A mini game's leaderboard, plus the signed-in reader's own best and rank. Public.
 */

import { NextResponse } from 'next/server'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { GameError, readBoard } from '@/lib/games/scores'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request, { params }) {
  const { game } = await params
  try {
    const board = await readBoard(game, chatAddressFromRequest(request))
    return NextResponse.json({ success: true, ...board }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof GameError) return NextResponse.json({ success: false, error: error.message }, { status: error.status })
    console.error('[GAMES_BOARD_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'The leaderboard could not be loaded' }, { status: 500 })
  }
}
