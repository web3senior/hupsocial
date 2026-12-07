/**
 * @file api/v1/islands/market/history/route.js
 * @description Hup Island real estate history (lib/islandMarket.js readDeals). GET: every deal
 * islands have been through, newest first: first sales from Hup, sales between players and gifts,
 * each with its price in USD at the time, plus each tier's first price and last sale. `?plot=N`
 * narrows it to one island.
 */

import pool from '@/lib/db'
import { readDeals } from '@/lib/islandMarket'
import { fail, ok } from '../../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    return ok(await readDeals(pool, { plot: new URL(request.url).searchParams.get('plot') }))
  } catch (error) {
    return fail(error, 'ISLAND_HISTORY_ERROR', 'Could not load the island history')
  }
}
