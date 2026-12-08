/**
 * @file api/v1/islands/theme/route.js
 * @description One Hup Island theme by id, whatever its dates (lib/islandThemes.js): the admin's
 * preview link, /islands?theme=<id>, shows it before it starts. Themes are only looks, nothing
 * private. The running theme itself comes with the world (api/v1/islands/world).
 */

import pool from '@/lib/db'
import { readTheme } from '@/lib/islandThemes'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    return ok(await readTheme(pool, new URL(request.url).searchParams.get('id')))
  } catch (error) {
    return fail(error, 'ISLAND_THEME_ERROR', 'Could not load that theme')
  }
}
