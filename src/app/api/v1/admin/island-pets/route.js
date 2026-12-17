/**
 * @file api/v1/admin/island-pets/route.js
 * @description Penny's pet shop for the admin, behind the admin pass (lib/adminPassServer.js). GET:
 * the Super Legendary seal's supply and how many are owned and held by open quotes. POST
 * `{ action: 'sealSupply', supply }` sets how many seals there may ever be; seals already owned stay.
 */

import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import { IslandError } from '@/lib/islandShop'
import { sealStock, setSealSupply } from '@/lib/islandPets'
import { fail, ok } from '../../islands/_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const read = async () => ({ seal: await sealStock(pool) })

export async function GET(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    return ok(await read())
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_PETS_ERROR', 'Could not load the pet shop')
  }
}

export async function POST(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'sealSupply') await setSealSupply(pool, body.supply)
    else throw new IslandError('Unknown action')
    return ok(await read())
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_PETS_ERROR', 'Could not save that')
  }
}
