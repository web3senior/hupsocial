/**
 * @file api/v1/radio/audio/[cid]/route.js
 * @description A station's track, served by range from Hup's disk copy (lib/radio/audioCache.js)
 * so a listener can join the broadcast part way through a file without waiting on a gateway.
 */

import { serveRadioAudio } from '@/lib/radio/audioCache'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// The first listener of a cold track waits for it to land on disk
export const maxDuration = 300

const handle = async (request, context) => {
  const { cid } = await context.params
  try {
    return await serveRadioAudio(String(cid), request)
  } catch (error) {
    console.error('[RADIO_AUDIO_ERROR]:', error?.message ?? error)
    return new Response('Could not load that track', { status: 502, headers: { 'Cache-Control': 'no-store' } })
  }
}

export const GET = handle
export const HEAD = handle
