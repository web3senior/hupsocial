/**
 * @file api/v1/islands/market/offers/route.js
 * @description Reads escrowed island offers back from the HupIslandOffers contract after a
 * wallet's transaction, and moves the island of an accepted one to its buyer (lib/islandOffers.js).
 * POST `{ offer }` for one offer, or `{ wallet }` for every offer that wallet made or has on its
 * islands. Nothing here is taken on trust: everything is read from the chain.
 */

import pool from '@/lib/db'
import { refreshOffers } from '@/lib/islandOffers'
import { fail, ok } from '../../_respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return ok(await refreshOffers(pool, await request.json().catch(() => null)))
  } catch (error) {
    return fail(error, 'ISLAND_OFFERS_ERROR', 'Could not read that offer')
  }
}
