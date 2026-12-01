/**
 * @file api/v1/islands/world/route.js
 * @description Everything the island shows every visitor: who holds each sold plot, its name and
 * what stands on it, plus the decor market objects those layouts may use (to load their models).
 */

import pool from '@/lib/db'
import { readIslandWorld } from '@/lib/islandShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    return ok(await readIslandWorld(pool), { 'Cache-Control': 'public, max-age=5, s-maxage=10' })
  } catch (error) {
    return fail(error, 'ISLAND_WORLD_ERROR', 'Could not load the island')
  }
}
