/**
 * @file api/v1/islands/tv/route.js
 * @description Island TVs (lib/islandTv.js). GET `?plot=12`: that island's TV, what's on and where
 * it's at (signed in, its owner gets the playlist even while it's switched off, and a gated event's
 * guests can watch). POST `{ plot, action, ... }` works the owner's remote (add, remove, play,
 * pause, resume, next, prev, length); `{ plot, action: 'report', video }` reports a video to the
 * admin. The wallet comes from the chat sign-in token (Authorization: Bearer).
 */

import pool from '@/lib/db'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { controlTv, readTv, reportTv } from '@/lib/islandTv'
import { IslandError } from '@/lib/islandShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    return ok(await readTv(pool, new URL(request.url).searchParams.get('plot'), chatAddressFromRequest(request)))
  } catch (error) {
    return fail(error, 'ISLAND_TV_ERROR', 'Could not load the TV')
  }
}

export async function POST(request) {
  try {
    const wallet = chatAddressFromRequest(request)
    if (!wallet) throw new IslandError('Sign in to do that', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'report') return ok(await reportTv(pool, wallet, body))
    return ok(await controlTv(pool, wallet, body))
  } catch (error) {
    return fail(error, 'ISLAND_TV_CONTROL_ERROR', 'Could not work the TV')
  }
}
