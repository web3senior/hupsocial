/**
 * @file app/api/v1/clash/[id]/route.js
 * @description One Hup Clash fight as a viewer may see it right now: only events whose reveal time
 * has passed. ?after=SEQ returns just the newer ones, so a live page never downloads a tape twice.
 * Public.
 */

import { NextResponse } from 'next/server'
import { ClashError, readMatchView } from '@/lib/clash/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request, { params }) {
  const { id } = await params
  if (!/^\d+$/.test(id)) return NextResponse.json({ success: false, error: 'Fight not found' }, { status: 404 })
  const after = Number(new URL(request.url).searchParams.get('after') ?? -1)
  try {
    const fight = await readMatchView(Number(id), Number.isInteger(after) && after >= -1 ? after : -1)
    return NextResponse.json({ success: true, fight }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof ClashError) return NextResponse.json({ success: false, error: error.message }, { status: error.status })
    console.error('[CLASH_READ_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'This fight could not be loaded' }, { status: 500 })
  }
}
