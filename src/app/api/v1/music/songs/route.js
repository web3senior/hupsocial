/**
 * @file api/v1/music/songs/route.js
 * @description POST { artistId, title, language, words|null, model? } starts a song with one of the
 * wallet's artists, for a payment that is not used yet (orders/route.js), and answers at once; the song is made after that, and its maker is told when it is
 * ready. Without a `model` it is made with the usual one.
 */

import { after } from 'next/server'
import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { checkWords, failFrom, make, ok, readBody, requireStorage, requireValues, requireWallet } from '@/lib/music/http'
import { checkSong } from '@/lib/music/rules'
import { readAllowance, requireAllowance, resumeSongs, startSong } from '@/lib/music/server'
import { secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'
// The song is made after the answer, in the same request as far as the server is concerned
export const maxDuration = 660

const CAPS = { perMinute: 5, perDay: 100 }

export async function POST(request) {
  try {
    const wallet = requireWallet(request)
    const body = await readBody(request)
    const values = requireValues(checkSong(body))
    requireStorage()
    if (secondsToWait(request, 'music-song', CAPS) > 0) throw new MusicError('That is a lot of tries. Wait a little and try again', 429)

    await resumeSongs(pool, make)
    // Asked again when the song is started, under a lock; here it saves checking words for nothing
    const allowance = await readAllowance(pool, wallet)
    requireAllowance(allowance)
    if (!allowance.paid) throw new MusicError('This song is not paid yet', 402)
    await checkWords([values.title, values.words].filter(Boolean).join('\n\n'))

    const song = await startSong(pool, wallet, body?.artistId, values)
    after(() => make(song.id))
    return ok(song)
  } catch (error) {
    return failFrom(error, 'SONG_START')
  }
}
