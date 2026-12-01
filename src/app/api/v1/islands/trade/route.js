/**
 * @file api/v1/islands/trade/route.js
 * @description The trading post at the pier: POST `{ trade, item? }` swaps finds or coins for digs,
 * better shovels, a treasure map, or coins (config/islandDig's TRADES). Signed in with the chat token.
 */

import pool from '@/lib/db'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { makeTrade } from '@/lib/islandDig'
import { IslandError } from '@/lib/islandShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    const wallet = chatAddressFromRequest(request)
    if (!wallet) throw new IslandError('Sign in to trade', 401)
    const body = await request.json().catch(() => null)
    return ok(await makeTrade(pool, wallet, String(body?.trade || ''), body?.item ? String(body.item) : undefined))
  } catch (error) {
    return fail(error, 'ISLAND_TRADE_ERROR', 'Could not make that trade')
  }
}
