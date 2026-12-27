/**
 * @file api/v1/music/route.js
 * @description Songs that are out: GET ?sort=new|popular|featured&q=&owner=&page=
 */

import { cleanText } from '@/lib/apps'
import pool from '@/lib/db'
import { PUBLIC, failFrom, ok, readOwner } from '@/lib/music/http'
import { listSongs } from '@/lib/music/server'

export const runtime = 'nodejs'

const SEARCH_MAX = 60

export async function GET(request) {
  try {
    const query = new URL(request.url).searchParams
    const search = cleanText(query.get('q')).slice(0, SEARCH_MAX)
    const owner = readOwner(query)
    if (owner === false) return ok({ songs: [], hasMore: false }, PUBLIC)
    return ok(await listSongs(pool, { sort: query.get('sort'), search, owner, page: query.get('page') }), PUBLIC)
  } catch (error) {
    return failFrom(error, 'SONGS')
  }
}
