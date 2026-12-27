/**
 * @file api/v1/music/artists/route.js
 * @description Artists. GET ?q=&owner=&page= lists the ones with a song out. POST makes one for the
 * signed-in wallet: { name, bio, picture, voice, tone, style, wallet }, where `wallet` gets its tips, or null
 * for the maker's own.
 */

import { cleanText } from '@/lib/apps'
import pool from '@/lib/db'
import { mayAdd, whyNoSong } from '@/lib/music/allowance'
import { MusicError } from '@/lib/music/error'
import { PUBLIC, checkPicture, checkWords, failFrom, ok, readBody, readOwner, requireValues, requireWallet } from '@/lib/music/http'
import { checkArtist } from '@/lib/music/rules'
import { createArtist, listArtists, readMine } from '@/lib/music/server'
import { requireTipWallet } from '@/lib/music/tips'
import { secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'
export const maxDuration = 90

const SEARCH_MAX = 60
const CAPS = { perMinute: 6, perDay: 40 }

export async function GET(request) {
  try {
    const query = new URL(request.url).searchParams
    const owner = readOwner(query)
    if (owner === false) return ok({ artists: [], hasMore: false }, PUBLIC)
    return ok(await listArtists(pool, { owner, search: cleanText(query.get('q')).slice(0, SEARCH_MAX), page: query.get('page') }), PUBLIC)
  } catch (error) {
    return failFrom(error, 'ARTISTS')
  }
}

export async function POST(request) {
  try {
    const wallet = requireWallet(request)
    const values = requireValues(checkArtist(await readBody(request)))
    if (secondsToWait(request, 'music-artist', CAPS) > 0) throw new MusicError('That is a lot of tries. Wait a little and try again', 429)

    // Checked before anything is asked of the outside: an artist is there to have songs
    const { allowance, artists } = await readMine(pool, wallet)
    if (!mayAdd(allowance)) throw new MusicError(whyNoSong(allowance), 403)
    if (artists.length < allowance.artistsAllowed) {
      if (values.wallet) await requireTipWallet(values.wallet)
      await Promise.all([checkWords([values.name, values.bio].filter(Boolean).join('. ')), checkPicture(values.picture)])
    }
    return ok(await createArtist(pool, wallet, values))
  } catch (error) {
    return failFrom(error, 'ARTIST_CREATE')
  }
}
