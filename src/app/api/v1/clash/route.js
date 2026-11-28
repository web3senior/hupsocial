/**
 * @file app/api/v1/clash/route.js
 * @description The Hup Clash lobby: live fights, recent results, the ladder and the roster. Public.
 */

import { NextResponse } from 'next/server'
import { readLobby } from '@/lib/clash/store'
import { ensureClashRunner } from '@/lib/clash/runner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  ensureClashRunner()
  try {
    return NextResponse.json({ success: true, ...(await readLobby()) }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    console.error('[CLASH_LOBBY_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'The Clash lobby could not be loaded' }, { status: 500 })
  }
}
