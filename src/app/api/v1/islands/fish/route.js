/**
 * @file api/v1/islands/fish/route.js
 * @description Fishing on Hup Island (lib/islandFish.js). GET: the signed-in wallet's rod, bait,
 * casts, creel and album, and the fishing season if one is on; `?board=1`: the biggest catch board
 * (open to everyone). POST `{ action: 'cast', spot }` casts a line (the server picks the fish and
 * when it bites), `{ action: 'reel' }` reels it in, and `{ action: 'sell'|'grill'|'bait'|'rod',
 * fish? }` trades with Trader Pete. The wallet comes from the chat sign-in token (Authorization:
 * Bearer), as for digging.
 */

import pool from '@/lib/db'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { castLine, fishTrade, readCatchBoard, readFishState, reelIn } from '@/lib/islandFish'
import { IslandError } from '@/lib/islandShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TRADES = new Set(['sell', 'grill', 'bait', 'rod'])

export async function GET(request) {
  try {
    const wallet = chatAddressFromRequest(request)
    if (new URL(request.url).searchParams.get('board')) return ok(await readCatchBoard(pool, wallet))
    return ok(await readFishState(pool, wallet))
  } catch (error) {
    return fail(error, 'ISLAND_FISH_STATE_ERROR', 'Could not load your fishing')
  }
}

export async function POST(request) {
  try {
    const wallet = chatAddressFromRequest(request)
    if (!wallet) throw new IslandError('Sign in to fish', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'cast') return ok(await castLine(pool, wallet, String(body?.spot || '')))
    if (body?.action === 'reel') return ok(await reelIn(pool, wallet))
    if (TRADES.has(body?.action)) return ok(await fishTrade(pool, wallet, body.action, body?.fish ? String(body.fish) : undefined))
    throw new IslandError('Cast or reel in')
  } catch (error) {
    return fail(error, 'ISLAND_FISH_ERROR', 'Could not fish there')
  }
}
