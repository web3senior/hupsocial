/**
 * @file api/v1/islands/market/confirm/route.js
 * @description Checks the market contract's Paid log for a purchase and moves the island to its buyer: `{ orderId, txHash }` (lib/islandMarket.js).
 */

import pool from '@/lib/db'
import { confirmIslandTrade } from '@/lib/islandMarket'
import { fail, ok } from '../../_respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return ok(await confirmIslandTrade(pool, await request.json().catch(() => null)))
  } catch (error) {
    return fail(error, 'ISLAND_MARKET_ERROR', 'Could not confirm that purchase')
  }
}
