/**
 * @file api/v1/music/albums/[id]/route.js
 * @description One album. GET: the album and its songs that are out, in their order. PATCH
 * { title, picture, songs } changes it and DELETE removes it without its songs, both for the wallet
 * that made it.
 */

import pool from '@/lib/db'
import { MusicError } from '@/lib/music/error'
import { PUBLIC, checkPicture, checkWords, failFrom, ok, readBody, requireValues, requireWallet } from '@/lib/music/http'
import { checkAlbum } from '@/lib/music/rules'
import { readAlbum, readOwnAlbum, removeAlbum, updateAlbum } from '@/lib/music/server'
import { secondsToWait } from '@/lib/requestLimits'

export const runtime = 'nodejs'
export const maxDuration = 90

const CAPS = { perMinute: 20, perDay: 200 }

export async function GET(request, { params }) {
  try {
    const found = await readAlbum(pool, (await params).id)
    if (!found) throw new MusicError('That album is not there', 404)
    return ok(found, PUBLIC)
  } catch (error) {
    return failFrom(error, 'ALBUM')
  }
}

export async function PATCH(request, { params }) {
  try {
    const wallet = requireWallet(request)
    const { id } = await params
    const values = requireValues(checkAlbum(await readBody(request)))
    if (secondsToWait(request, 'music-album-change', CAPS) > 0) throw new MusicError('That is a lot of changes. Wait a little and try again', 429)
    const before = await readOwnAlbum(pool, wallet, id)
    await Promise.all([values.title !== before.title && checkWords(values.title, { original: false }), values.picture !== before.picture && checkPicture(values.picture)])
    return ok(await updateAlbum(pool, wallet, id, values))
  } catch (error) {
    return failFrom(error, 'ALBUM_UPDATE')
  }
}

export async function DELETE(request, { params }) {
  try {
    await removeAlbum(pool, requireWallet(request), (await params).id)
    return ok(null)
  } catch (error) {
    return failFrom(error, 'ALBUM_REMOVE')
  }
}
