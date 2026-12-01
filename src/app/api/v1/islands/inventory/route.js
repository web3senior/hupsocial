/**
 * @file api/v1/islands/inventory/route.js
 * @description A wallet's plots on Hup Island and the decor market objects it holds (with how many
 * copies are placed), plus the market itself: everything the plot editor and the market page need.
 */

import pool from '@/lib/db'
import { readInventory } from '@/lib/islandShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const address = new URL(request.url).searchParams.get('address') || ''
    return ok(await readInventory(pool, address))
  } catch (error) {
    return fail(error, 'ISLAND_INVENTORY_ERROR', 'Could not load your island things')
  }
}
