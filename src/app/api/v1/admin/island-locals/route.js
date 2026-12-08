/**
 * @file api/v1/admin/island-locals/route.js
 * @description The island's regulars (Mara, Kai, Juno), for the admin, behind the admin pass
 * (lib/adminPassServer.js). GET: what they know (`everyone`, and each regular's under `locals`).
 * POST `{ action: 'knowledge', key, text }` sets one: `key` is 'all' for every regular, else a
 * regular's short id (mara, kai, juno). The presence server adds it to their AI prompt within half
 * a minute.
 */

import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import { readLocalsAdmin, setLocalKnowledge } from '@/lib/islandLocalsAdmin'
import { IslandError } from '@/lib/islandShop'
import { fail, ok } from '../../islands/_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    return ok(await readLocalsAdmin(pool))
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_LOCALS_ERROR', 'Could not load the locals')
  }
}

export async function POST(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'knowledge') await setLocalKnowledge(pool, String(body.key ?? ''), body.text)
    else throw new IslandError('Unknown action')
    return ok(await readLocalsAdmin(pool))
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_LOCALS_ERROR', 'Could not save that')
  }
}
