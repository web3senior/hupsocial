/**
 * @file api/v1/admin/island-themes/route.js
 * @description Hup Island seasons and holidays for the admin, behind the admin pass
 * (lib/adminPassServer.js). GET: every theme, latest start first, each marked showing, upcoming,
 * over or hidden (overlapped by a later one). POST `{ action: 'save', id?, name, preset, startsAt,
 * endsAt, config }` creates or updates one (times in ms; config/islandThemes.js's settings);
 * `{ action: 'delete', id }` removes one.
 */

import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import { deleteTheme, listThemes, saveTheme } from '@/lib/islandThemes'
import { IslandError } from '@/lib/islandShop'
import { fail, ok } from '../../islands/_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    return ok(await listThemes(pool))
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_THEMES_ERROR', 'Could not load the themes')
  }
}

export async function POST(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'save') await saveTheme(pool, body)
    else if (body?.action === 'delete') await deleteTheme(pool, body.id)
    else throw new IslandError('Unknown action')
    return ok(await listThemes(pool))
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_THEMES_ERROR', 'Could not save that')
  }
}
