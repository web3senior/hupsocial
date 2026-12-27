/**
 * @file api/v1/music/songs/[id]/audio/route.js
 * @description GET: the sound of a song that is out. A listener's browser keeps it for a day, so hearing
 * a song again does not load it again; a song taken down is gone for everyone else at once.
 */

import pool from '@/lib/db'
import { serveHostedFile } from '@/lib/hostedFile'
import { MusicError } from '@/lib/music/error'
import { failFrom } from '@/lib/music/http'
import { songRecording } from '@/lib/music/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request, { params }) {
  try {
    const recording = await songRecording(pool, (await params).id)
    if (!recording) throw new MusicError('That song is not there', 404)
    return await serveHostedFile(request, new URL(recording).pathname.split('/').at(-1), 'private, max-age=86400')
  } catch (error) {
    return failFrom(error, 'AUDIO')
  }
}
