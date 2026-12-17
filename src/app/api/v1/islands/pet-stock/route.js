/**
 * @file api/v1/islands/pet-stock/route.js
 * @description How many Super Legendary seals are left in Penny's pet shop (lib/islandPets's
 * sealStock): the admin's supply, how many are owned and how many open quotes hold one. For the
 * shop to show; the quote is what really refuses one when none are left.
 */

import pool from '@/lib/db'
import { petTablesMissing, sealStock } from '@/lib/islandPets'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const { supply, left } = await sealStock(pool).catch((error) => {
      throw petTablesMissing(error) ?? error
    })
    return ok({ seal: { supply, left } }, { 'Cache-Control': 'no-store' })
  } catch (error) {
    return fail(error, 'ISLAND_PET_STOCK_ERROR', 'Could not read the pet shop’s stock')
  }
}
