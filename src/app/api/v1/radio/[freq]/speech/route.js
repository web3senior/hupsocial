/**
 * @file api/v1/radio/[freq]/speech/route.js
 * @description The owner's text read aloud. POST { text, voice } answers with the MP3 to
 * preview; it is added to the playlist as an ordinary upload afterwards.
 */

import { radioFail, readBody } from '@/lib/radio/http'
import { radioAddressFromRequest } from '@/lib/radio/session'
import { speakForStation } from '@/lib/radio/speech'

export const runtime = 'nodejs'
export const maxDuration = 90

export async function POST(request, context) {
  try {
    const { freq } = await context.params
    const audio = await speakForStation(radioAddressFromRequest(request), freq, await readBody(request))
    return new Response(audio, {
      headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': String(audio.length), 'Cache-Control': 'private, no-store' },
    })
  } catch (error) {
    return radioFail(error, 'RADIO_SPEECH_ERROR', 'Could not read that text aloud')
  }
}
