/**
 * @file api/v1/islands/quote/release/route.js
 * @description Lets go of an unpaid island order its buyer won't pay after all (they declined in
 * their wallet), so what it held is free again at once (lib/islandShop.js).
 */

import pool from '@/lib/db'
import { releaseIslandOrder } from '@/lib/islandShop'
import { fail, ok } from '../../_respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return ok(await releaseIslandOrder(pool, await request.json().catch(() => null)))
  } catch (error) {
    return fail(error, 'ISLAND_RELEASE_ERROR', 'Could not release that order')
  }
}
