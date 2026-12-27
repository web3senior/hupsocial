/**
 * @file api/v1/music/words/route.js
 * @description POST { artistId, idea, language } writes a title and words for a song, to be read
 * and changed before the song is made. Only for a wallet that could make a song right now.
 */

import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { checkWords, failFrom, ok, readBody, requireValues, requireWallet } from '@/lib/music/http'
import { checkIdea } from '@/lib/music/rules'
import { readAllowance, readMine, requireAllowance } from '@/lib/music/server'
import { writeWords } from '@/lib/music/studio'
import { secondsForAll, secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'
export const maxDuration = 90

const CAPS = { perMinute: 5, perDay: 30 }
// Writing is free for people and costs Hup a little, so there is an end to it for everyone together
const CAPS_FOR_ALL = { perMinute: 60, perDay: 2000 }

export async function POST(request) {
  try {
    const wallet = requireWallet(request)
    const body = await readBody(request)
    const wish = requireValues(checkIdea(body))
    if (secondsToWait(request, 'music-words', CAPS) > 0) throw new MusicError('That is a lot of tries. Wait a little and try again', 429)

    requireAllowance(await readAllowance(pool, wallet))
    const artist = (await readMine(pool, wallet)).artists.find(({ id }) => id === Number(body?.artistId))
    if (!artist) throw new MusicError('That artist is not there', 404)

    if (secondsForAll('music-words', CAPS_FOR_ALL) > 0) throw new MusicError('Hup has written a lot of songs today. Write your own words, or come back later', 503)
    await checkWords(wish.idea, { original: false })
    return ok(await writeWords(wish, artist))
  } catch (error) {
    return failFrom(error, 'WORDS')
  }
}
