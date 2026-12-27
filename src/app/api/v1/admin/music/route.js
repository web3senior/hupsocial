/**
 * @file api/v1/admin/music/route.js
 * @description Making and uploading songs, for the admin, behind the admin pass (lib/adminPassServer.js).
 * GET: who can do it, the limits and prices, what has been made, spent and earned. POST { door, total, uploads,
 * prices } changes that.
 */

import { hasAdminPass } from '@/lib/adminPassServer'
import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { failFrom, ok, readBody } from '@/lib/music/http'
import { readMusicOverview, saveMusicSettings } from '@/lib/music/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const requirePass = async (request) => {
  if (!(await hasAdminPass(request))) throw new MusicError('Admin pass required', 401)
}

export async function GET(request) {
  try {
    await requirePass(request)
    return ok(await readMusicOverview(pool))
  } catch (error) {
    return failFrom(error, 'ADMIN_READ')
  }
}

export async function POST(request) {
  try {
    await requirePass(request)
    await saveMusicSettings(pool, await readBody(request)).catch((error) => {
      if (error?.code === 'ER_NO_SUCH_TABLE') throw new MusicError('This cannot be saved yet: run the 20261226-music.sql migration', 503)
      throw error
    })
    return ok(await readMusicOverview(pool))
  } catch (error) {
    return failFrom(error, 'ADMIN_WRITE')
  }
}
