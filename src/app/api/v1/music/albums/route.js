/**
 * @file api/v1/music/albums/route.js
 * @description Albums. GET ?q=&owner=&page= lists the ones with a song out. POST makes one for the
 * signed-in wallet: { artistId, title, picture, songs }, where `songs` are numbers in their order.
 */

import { cleanText } from '@/lib/apps'
import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { PUBLIC, checkPicture, checkWords, failFrom, ok, readBody, readOwner, requireValues, requireWallet } from '@/lib/music/http'
import { checkAlbum } from '@/lib/music/rules'
import { createAlbum, listAlbums } from '@/lib/music/server'
import { secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'
export const maxDuration = 90

const SEARCH_MAX = 60
const CAPS = { perMinute: 10, perDay: 100 }

export async function GET(request) {
  try {
    const query = new URL(request.url).searchParams
    const owner = readOwner(query)
    if (owner === false) return ok({ albums: [], hasMore: false }, PUBLIC)
    return ok(await listAlbums(pool, { owner, search: cleanText(query.get('q')).slice(0, SEARCH_MAX), page: query.get('page') }), PUBLIC)
  } catch (error) {
    return failFrom(error, 'ALBUMS')
  }
}

export async function POST(request) {
  try {
    const wallet = requireWallet(request)
    const body = await readBody(request)
    const values = requireValues(checkAlbum(body))
    if (secondsToWait(request, 'music-album', CAPS) > 0) throw new MusicError('That is a lot of tries. Wait a little and try again', 429)
    await Promise.all([checkWords(values.title, { original: false }), checkPicture(values.picture)])
    return ok(await createAlbum(pool, wallet, body?.artistId, values))
  } catch (error) {
    return failFrom(error, 'ALBUM_CREATE')
  }
}
