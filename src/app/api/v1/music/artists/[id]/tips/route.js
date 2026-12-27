/**
 * @file api/v1/music/artists/[id]/tips/route.js
 * @description Tips for an artist. GET: where they go, and what kind of wallet that is. POST
 * { networkId, hash, from, to, songId } keeps one that was sent, once it is found onchain; the transfer
 * itself shows who gave it, so nobody has to sign in.
 */

import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { failFrom, ok, readBody } from '@/lib/music/http'
import { readTipTarget, recordTip } from '@/lib/music/tips'
import { secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'
export const maxDuration = 60

const LOOKS = { perMinute: 30, perDay: 600 }
const TIPS = { perMinute: 20, perDay: 300 }

export async function GET(request, { params }) {
  try {
    if (secondsToWait(request, 'artist-tip-target', LOOKS) > 0) throw new MusicError('That is a lot of tries. Wait a little and try again', 429)
    return ok(await readTipTarget(pool, (await params).id))
  } catch (error) {
    return failFrom(error, 'TIP_TARGET')
  }
}

export async function POST(request, { params }) {
  try {
    if (secondsToWait(request, 'artist-tip', TIPS) > 0) throw new MusicError('That is a lot of tips. Wait a little and try again', 429)
    return ok(await recordTip(pool, (await params).id, await readBody(request)))
  } catch (error) {
    return failFrom(error, 'TIP')
  }
}
