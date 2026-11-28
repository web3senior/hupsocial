/**
 * @file app/api/v1/games/[game]/runs/route.js
 * @description Starts a timed mini game run (POST). No sign-in: anyone can play, and the score is
 * claimed for a wallet when the run ends.
 */

import { NextResponse } from 'next/server'
import { GameError, startRun } from '@/lib/games/scores'

export const runtime = 'nodejs'

export async function POST(_request, { params }) {
  const { game } = await params
  try {
    return NextResponse.json({ success: true, runId: await startRun(game) })
  } catch (error) {
    if (error instanceof GameError) return NextResponse.json({ success: false, error: error.message }, { status: error.status })
    console.error('[GAMES_RUN_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'The game could not start' }, { status: 500 })
  }
}
