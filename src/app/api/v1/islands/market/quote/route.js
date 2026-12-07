/**
 * @file api/v1/islands/market/quote/route.js
 * @description Opens or hands back the purchase a buyer pays through the market contract: `{ buyer, plot }` for a listed island (held 15 minutes) or `{ buyer, offer }` for their accepted offer (lib/islandMarket.js).
 */

import pool from '@/lib/db'
import { quoteIslandTrade } from '@/lib/islandMarket'
import { fail, ok } from '../../_respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return ok(await quoteIslandTrade(pool, await request.json().catch(() => null)))
  } catch (error) {
    return fail(error, 'ISLAND_MARKET_ERROR', 'Could not price that island')
  }
}
