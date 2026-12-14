/**
 * @file api/v1/islands/wardrobe/route.js
 * @description What a wallet owns of Hup Island's wardrobe (lib/islandWardrobe.js). Buying goes
 * through the island shop's quote and confirm (kind 'wear').
 */

import pool from '@/lib/db'
import { readWardrobe } from '@/lib/islandWardrobe'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'

export async function GET(request) {
  try {
    const address = new URL(request.url).searchParams.get('address') || ''
    return ok(await readWardrobe(pool, address))
  } catch (error) {
    return fail(error, 'ISLAND_WARDROBE_ERROR', 'Could not read the closet')
  }
}
