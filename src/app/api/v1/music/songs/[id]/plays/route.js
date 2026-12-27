/**
 * @file api/v1/music/songs/[id]/plays/route.js
 * @description POST counts that a song was heard, once a day for each listener. The listener is known
 * by address and browser, of which only a hash that changes daily is kept.
 */

import pool from '@/lib/db'
import { failFrom, ok } from '@/lib/music/http'
import { countPlay } from '@/lib/music/server'
import { secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'

const CAPS = { perMinute: 10, perDay: 600 }

export async function POST(request, { params }) {
  try {
    if (secondsToWait(request, 'music-play', CAPS) > 0) return ok({ counted: false })
    const from = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || ''
    const listener = `${from}|${request.headers.get('user-agent') ?? ''}`
    return ok({ counted: await countPlay(pool, (await params).id, listener) })
  } catch (error) {
    return failFrom(error, 'PLAY')
  }
}
