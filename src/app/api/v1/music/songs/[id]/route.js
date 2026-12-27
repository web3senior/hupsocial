/**
 * @file api/v1/music/songs/[id]/route.js
 * @description One song. GET: a song that is out, with its words. PATCH and DELETE are for the wallet
 * that made it: PATCH { title?, words?, picture?, album?, published? } changes what is given, and
 * { language?, ai? } of a song from elsewhere. `words` are those people read, the singing stays. `album`
 * is the number of one, { title } for a new one, or null for none.
 */

import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { PUBLIC, checkPicture, checkWords, discard, failFrom, ok, readBody, requireValues, requireWallet } from '@/lib/music/http'
import { checkSongChange } from '@/lib/music/rules'
import { readFinishedSong, readSong, removeSong, updateSong } from '@/lib/music/server'
import { secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'
export const maxDuration = 90

const CAPS = { perMinute: 20, perDay: 200 }
// Of a song itself. The last two only of one from elsewhere
const FIELDS = ['title', 'words', 'picture', 'language', 'ai']

/** What the maker of a song wants to have changed about it, checked. */
const readChange = async (request, song, body) => {
  if (![...FIELDS, 'album'].some((name) => body?.[name] !== undefined)) return {}
  if (secondsToWait(request, 'music-song-change', CAPS) > 0) throw new MusicError('That is a lot of changes. Wait a little and try again', 429)
  // The singing of a song made here stays, so its language does, and whether there is any
  const sung = !song.model ? {} : { language: song.language, words: song.words === null ? null : (body.words ?? song.words) }
  const wanted = requireValues(checkSongChange({ ...song, album: song.album?.id ?? null, ...body, ...sung }, song))

  const change = {}
  for (const name of FIELDS) if (wanted[name] !== undefined && wanted[name] !== song[name]) change[name] = wanted[name]
  if (wanted.album?.title || wanted.album !== (song.album?.id ?? null)) change.album = wanted.album
  const texts = [change.title, change.album?.title, change.words].filter(Boolean)
  await Promise.all([
    // Only words to sing can be somebody else's song
    texts.length > 0 && checkWords(texts.join('\n\n'), { original: Boolean(change.words) }),
    change.picture && checkPicture(change.picture),
  ])
  return change
}

export async function GET(request, { params }) {
  try {
    const song = await readSong(pool, (await params).id)
    if (!song) throw new MusicError('That song is not there', 404)
    return ok(song, PUBLIC)
  } catch (error) {
    return failFrom(error, 'SONG')
  }
}

export async function PATCH(request, { params }) {
  try {
    const wallet = requireWallet(request)
    const { id } = await params
    const body = await readBody(request)
    const change = await readChange(request, await readFinishedSong(pool, wallet, id), body)
    if (typeof body?.published === 'boolean') change.published = body.published
    return ok(await updateSong(pool, wallet, id, change))
  } catch (error) {
    return failFrom(error, 'SONG_UPDATE')
  }
}

export async function DELETE(request, { params }) {
  try {
    await removeSong(pool, requireWallet(request), (await params).id, { discard })
    return ok(null)
  } catch (error) {
    return failFrom(error, 'SONG_REMOVE')
  }
}
