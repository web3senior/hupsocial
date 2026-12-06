/**
 * @file api/v1/islands/dog/route.js
 * @description Coco's food bowl and who fed her: how full it is, this week's and all-time top
 * feeders, and her Universal Profile for tips (lib/islandDogShop). What her card shows.
 */

import pool from '@/lib/db'
import { readDogShop } from '@/lib/islandDogShop'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'

export async function GET() {
  try {
    return ok(await readDogShop(pool))
  } catch (error) {
    return fail(error, 'ISLAND_DOG_ERROR', 'Could not read Coco’s bowl')
  }
}
