/**
 * @file app/api/v1/games/[game]/runs/[run]/route.js
 * @description Ends a run with its score (POST {score}), and with a chat session token also claims
 * it for that wallet's leaderboard entry. Posting again later with a token claims a finished run.
 */

import { NextResponse } from 'next/server'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { finishRun, GameError } from '@/lib/games/scores'

export const runtime = 'nodejs'

export async function POST(request, { params }) {
  const { game, run } = await params
  const body = await request.json().catch(() => ({}))
  try {
    const result = await finishRun(game, run, { score: body?.score, address: chatAddressFromRequest(request) })
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    if (error instanceof GameError) return NextResponse.json({ success: false, error: error.message }, { status: error.status })
    console.error('[GAMES_FINISH_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'The score could not be saved' }, { status: 500 })
  }
}
