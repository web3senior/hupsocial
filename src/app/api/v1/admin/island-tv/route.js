/**
 * @file api/v1/admin/island-tv/route.js
 * @description Island TVs for the admin, behind the admin pass (lib/adminPassServer.js). GET:
 * every TV with what's on it and its open reports, most reported first. POST `{ action: 'off',
 * plot, off }` switches a TV off (or back on) and settles its reports; `{ action: 'dismiss', id }`
 * dismisses one report.
 */

import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import { IslandError } from '@/lib/islandShop'
import { dismissTvReport, listTvsForAdmin, setTvSwitchedOff } from '@/lib/islandTv'
import { fail, ok } from '../../islands/_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    return ok({ tvs: await listTvsForAdmin(pool) })
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_TV_ERROR', 'Could not load island TVs')
  }
}

export async function POST(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'off') await setTvSwitchedOff(pool, body.plot, body.off === true)
    else if (body?.action === 'dismiss') await dismissTvReport(pool, body.id)
    else throw new IslandError('Unknown action')
    return ok({ tvs: await listTvsForAdmin(pool) })
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_TV_ERROR', 'Could not save that')
  }
}
