/**
 * @file api/v1/music/orders/route.js
 * @description Paying for a song made with AI. GET says whether songs are on sale and what each coin that
 * pays for one is worth. POST { artistId, title, language, words|null, model, chainId, priceUsd } checks the
 * song and opens an order for it, so nobody pays for one that Hup would refuse.
 */

import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { checkWords, failFrom, make, ok, readBody, requireStorage, requireValues, requireWallet } from '@/lib/music/http'
import { checkSong } from '@/lib/music/rules'
import { requireStart, resumeSongs } from '@/lib/music/server'
import { quoteSong, readSongOffer } from '@/lib/music/songShop'
import { secondsForAll, secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'
export const maxDuration = 90

const CAPS = { perMinute: 5, perDay: 60 }
// Looking at words costs Hup a little, also when nobody pays after it
const CAPS_FOR_ALL = { perMinute: 60, perDay: 3000 }

export async function GET() {
  try {
    return ok(await readSongOffer())
  } catch (error) {
    return failFrom(error, 'ORDER_OFFER')
  }
}

export async function POST(request) {
  try {
    const wallet = requireWallet(request)
    const body = await readBody(request)
    const values = requireValues(checkSong(body))
    requireStorage()
    if (secondsToWait(request, 'music-order', CAPS) > 0) throw new MusicError('That is a lot of tries. Wait a little and try again', 429)
    await resumeSongs(pool, make)
    await requireStart(pool, wallet, body.artistId)
    if (secondsForAll('music-order', CAPS_FOR_ALL) > 0) throw new MusicError('Many songs are being started right now. Try again later', 503)
    await checkWords([values.title, values.words].filter(Boolean).join('\n\n'))
    return ok(await quoteSong(wallet, Number(body.artistId), values, { chainId: body.chainId, priceUsd: body.priceUsd }))
  } catch (error) {
    return failFrom(error, 'ORDER')
  }
}
