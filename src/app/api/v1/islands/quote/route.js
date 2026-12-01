/**
 * @file api/v1/islands/quote/route.js
 * @description Prices plots or decor market objects in a network's coin and opens an order, holding
 * them for the buyer while they pay (lib/islandShop.js).
 */

import pool from '@/lib/db'
import { quoteIslandOrder } from '@/lib/islandShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return ok(await quoteIslandOrder(pool, await request.json().catch(() => null)))
  } catch (error) {
    return fail(error, 'ISLAND_QUOTE_ERROR', 'Could not price that')
  }
}
