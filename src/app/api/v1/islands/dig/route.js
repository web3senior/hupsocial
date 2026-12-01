/**
 * @file api/v1/islands/dig/route.js
 * @description Treasure digging on Hup Island. GET: today's dig spots (which are dug), plus the
 * signed-in wallet's digs, shovel, coins, finds, private spots and any hidden chest. POST
 * `{ spot, action: 'start'|'finish' }`: a dig is started, then finished once the shovel's time is up
 * (the server times it). The wallet comes from the chat sign-in token (Authorization: Bearer), the
 * same one-time signature the island uses to show your name.
 */

import pool from '@/lib/db'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { finishDig, readDigState, startDig } from '@/lib/islandDig'
import { IslandError } from '@/lib/islandShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    return ok(await readDigState(pool, chatAddressFromRequest(request)))
  } catch (error) {
    return fail(error, 'ISLAND_DIG_STATE_ERROR', 'Could not load the dig spots')
  }
}

export async function POST(request) {
  try {
    const wallet = chatAddressFromRequest(request)
    if (!wallet) throw new IslandError('Sign in to dig', 401)
    const body = await request.json().catch(() => null)
    const spot = Number(body?.spot)
    if (body?.action === 'start') return ok(await startDig(pool, wallet, spot))
    if (body?.action === 'finish') return ok(await finishDig(pool, wallet, spot))
    throw new IslandError('Start or finish a dig')
  } catch (error) {
    return fail(error, 'ISLAND_DIG_ERROR', 'Could not dig there')
  }
}
