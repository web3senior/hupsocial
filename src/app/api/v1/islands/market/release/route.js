/**
 * @file api/v1/islands/market/release/route.js
 * @description Lets go of a listing's hold its buyer won't pay after all: `{ orderId, buyer }` (lib/islandMarket.js).
 */

import pool from '@/lib/db'
import { releaseIslandTrade } from '@/lib/islandMarket'
import { fail, ok } from '../../_respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return ok(await releaseIslandTrade(pool, await request.json().catch(() => null)))
  } catch (error) {
    return fail(error, 'ISLAND_MARKET_ERROR', 'Could not release that')
  }
}
