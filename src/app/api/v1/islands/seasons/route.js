/**
 * @file api/v1/islands/seasons/route.js
 * @description Every treasure season that has started, newest first: its prize, its winner and the
 * transfer that paid them.
 */

import pool from '@/lib/db'
import { listPublicSeasons } from '@/lib/islandDig'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    return ok(await listPublicSeasons(pool))
  } catch (error) {
    return fail(error, 'ISLAND_SEASONS_ERROR', 'Could not load the seasons')
  }
}
