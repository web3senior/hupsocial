/**
 * @file api/v1/islands/confirm/route.js
 * @description Grants an island order once the transfer paying it checks out onchain. Safe to call
 * again for the same order and transfer.
 */

import pool from '@/lib/db'
import { confirmIslandOrder } from '@/lib/islandShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return ok(await confirmIslandOrder(pool, await request.json().catch(() => null)))
  } catch (error) {
    return fail(error, 'ISLAND_CONFIRM_ERROR', 'Could not confirm that purchase')
  }
}
