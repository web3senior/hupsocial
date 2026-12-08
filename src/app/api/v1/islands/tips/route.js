/**
 * @file api/v1/islands/tips/route.js
 * @description POST { hash, from, to }: a tip one islander sent another, reported by the tipper's
 * browser once it's confirmed. lib/islandTips.js checks the LYX transfer onchain, keeps it once and
 * tells the islander who tipped them.
 */

import pool from '@/lib/db'
import { recordIslandTip } from '@/lib/islandTips'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return ok(await recordIslandTip(pool, await request.json().catch(() => null)))
  } catch (error) {
    return fail(error, 'ISLAND_TIP_ERROR', 'Could not record that tip')
  }
}
