/**
 * @file api/v1/admin/island-dog/route.js
 * @description Coco the island dog, for the admin, behind the admin pass (lib/adminPassServer.js).
 * GET: her bowl, what her chats have cost, treat packs sold, where pack payments go (`payee`, null
 * for the island treasury) and that treasury (`treasury`). POST `{ action: 'payee', address }` sets
 * where treat pack payments go; an empty address sends them to the island treasury again. Orders
 * already quoted keep paying the address they were quoted. `{ action: 'knowledge', text }` sets what
 * she knows (added to her AI prompt; the presence server picks it up within half a minute).
 */

import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import { readDogAdmin, setKnowledge, setPayee } from '@/lib/islandDogShop'
import { IslandError, islandTreasury } from '@/lib/islandShop'
import { fail, ok } from '../../islands/_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const read = async () => ({ ...(await readDogAdmin(pool)), treasury: islandTreasury() })

export async function GET(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    return ok(await read())
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_DOG_ERROR', 'Could not load Coco')
  }
}

export async function POST(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'payee') await setPayee(pool, body.address)
    else if (body?.action === 'knowledge') await setKnowledge(pool, body.text)
    else throw new IslandError('Unknown action')
    return ok(await read())
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_DOG_ERROR', 'Could not save that')
  }
}
