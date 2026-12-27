/**
 * @file api/v1/music/uploads/route.js
 * @description POST takes in a song that was made elsewhere: a form with the song as `song`, JSON
 * { artistId, title, language, words?, ai, rights }, and its MP3 as `file`. Nobody but its owner hears it
 * until they publish it (PATCH songs/[id]).
 */

import { UPLOAD_MAX_BYTES } from '@/config/music'
import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { checkWords, discard, failFrom, ok, requireStorage, requireValues, requireWallet, store } from '@/lib/music/http'
import { checkUpload } from '@/lib/music/rules'
import { addUpload } from '@/lib/music/server'
import { secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'
export const maxDuration = 120

const CAPS = { perMinute: 10, perDay: 100 }
// The song and the words around it
const LARGEST_REQUEST = UPLOAD_MAX_BYTES + 64_000

const readSong = (form) => {
  try {
    return JSON.parse(form.get('song'))
  } catch {
    return null
  }
}

export async function POST(request) {
  try {
    const wallet = requireWallet(request)
    // All of this before the file is read into the memory
    const size = Number(request.headers.get('content-length'))
    if (!size) throw new MusicError('Send the file again', 411)
    if (size > LARGEST_REQUEST) {
      const problem = `That file is too large. Songs can have up to ${UPLOAD_MAX_BYTES / 1024 / 1024} MB.`
      throw new MusicError(problem, 413, { file: problem })
    }
    if (secondsToWait(request, 'music-upload', CAPS) > 0) throw new MusicError('That is a lot of uploads. Wait a little and try again', 429)

    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    const body = form && readSong(form)
    if (!(file instanceof Blob)) throw new MusicError('Pick the file of your song.', 400, { file: 'Pick the file of your song.' })
    const values = requireValues(checkUpload(body))
    requireStorage()
    return ok(await addUpload(pool, wallet, body.artistId, values, Buffer.from(await file.arrayBuffer()), { checkWords, store, discard }))
  } catch (error) {
    return failFrom(error, 'UPLOAD')
  }
}
