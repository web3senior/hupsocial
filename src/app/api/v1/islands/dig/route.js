/**
 * @file api/v1/islands/dig/route.js
 * @description Treasure digging on Hup Island. GET: today's dig spots (which are dug), plus the
 * signed-in wallet's digs, shovel, coins, finds, private spots and any hidden chest. POST
 * `{ spot, action: 'start'|'finish' }`: a dig is started, then finished once the shovel's time is up
 * (the server times it). The wallet comes from the chat sign-in token (Authorization: Bearer), the
 * same one-time signature the island uses to show your name. GET `?log=1`: the signed-in wallet's
 * last 50 digs (when, where, free or bought, what was found), for the Treasure dialog's History tab.
 * GET `?round=<YYYYMMDD-n|now>`: who dug in that dig round and who didn't (anyone who dug in the
 * week before), for the Rounds tab; open to everyone, no sign-in. POST `{ action: 'drink'|'coconut' }`:
 * water at the waterfall or its stream, a coconut from a palm (config/islandNeeds.js).
 */

import pool from '@/lib/db'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { finishDig, readDigLog, readDigState, readRoundReport, refillNeeds, startDig } from '@/lib/islandDig'
import { IslandError } from '@/lib/islandShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const params = new URL(request.url).searchParams
    if (params.get('round')) return ok(await readRoundReport(pool, params.get('round')))
    const wallet = chatAddressFromRequest(request)
    if (params.get('log')) {
      if (!wallet) throw new IslandError('Sign in to see your digs', 401)
      return ok({ entries: await readDigLog(pool, { wallet, limit: 50 }) })
    }
    return ok(await readDigState(pool, wallet))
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
    // Food and water from the island: a drink at the waterfall or its stream, a coconut from a palm
    if (body?.action === 'drink' || body?.action === 'coconut') return ok(await refillNeeds(pool, wallet, body.action))
    throw new IslandError('Start or finish a dig')
  } catch (error) {
    return fail(error, 'ISLAND_DIG_ERROR', 'Could not dig there')
  }
}
