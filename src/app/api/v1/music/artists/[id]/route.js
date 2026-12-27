/**
 * @file api/v1/music/artists/[id]/route.js
 * @description One artist. GET: the artist and all songs that are out, most played first. PATCH
 * changes it, also where its tips go, and DELETE removes it with all its songs and albums, both for the
 * wallet that made it.
 */

import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { PUBLIC, checkPicture, checkWords, discard, failFrom, ok, readBody, requireValues, requireWallet } from '@/lib/music/http'
import { checkArtist } from '@/lib/music/rules'
import { listSongs, readArtist, removeArtist, updateArtist } from '@/lib/music/server'
import { requireTipWallet } from '@/lib/music/tips'
import { secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'
export const maxDuration = 90

const SONGS_SHOWN = 100
const CAPS = { perMinute: 6, perDay: 40 }

export async function GET(request, { params }) {
  try {
    const artist = await readArtist(pool, (await params).id)
    if (!artist) throw new MusicError('That artist is not there', 404)
    const { songs } = await listSongs(pool, { artist: artist.id, sort: 'popular', limit: SONGS_SHOWN })
    return ok({ artist, songs }, PUBLIC)
  } catch (error) {
    return failFrom(error, 'ARTIST')
  }
}

export async function PATCH(request, { params }) {
  try {
    const wallet = requireWallet(request)
    const { id } = await params
    const values = requireValues(checkArtist(await readBody(request)))
    if (secondsToWait(request, 'music-artist', CAPS) > 0) throw new MusicError('That is a lot of changes. Wait a little and try again', 429)
    const before = await readArtist(pool, id)
    if (before?.owner === wallet) {
      if (values.wallet && values.wallet !== before.wallet) await requireTipWallet(values.wallet)
      const changed = [values.name, values.bio].filter((text, index) => text && text !== [before.name, before.bio][index])
      await Promise.all([changed.length > 0 && checkWords(changed.join('. ')), values.picture !== before.picture && checkPicture(values.picture)])
    }
    return ok(await updateArtist(pool, wallet, id, values))
  } catch (error) {
    return failFrom(error, 'ARTIST_UPDATE')
  }
}

export async function DELETE(request, { params }) {
  try {
    await removeArtist(pool, requireWallet(request), (await params).id, { discard })
    return ok(null)
  } catch (error) {
    return failFrom(error, 'ARTIST_REMOVE')
  }
}
