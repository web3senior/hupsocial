/**
 * @file api/v1/users/intro/speech/route.js
 * @description Hup's own voices for talking intros. GET lists the ones there are. POST
 * { text, voice } answers with the MP3, to be heard before the intro is saved.
 */

import { NextResponse } from 'next/server'
import { IntroError } from '@/lib/intro/claim'
import { readIntroAloud } from '@/lib/intro/server'
import { secondsToWait } from '@/lib/requestLimits'
import { listVoices } from '@/lib/speechEngine'

export const runtime = 'nodejs'
export const maxDuration = 90

// Hup pays for each reading: enough to hear every voice and change the words a few times
const CAPS = { perMinute: 8, perDay: 25 }

export function GET() {
  return NextResponse.json({ success: true, data: { voices: listVoices() } }, { headers: { 'Cache-Control': 'public, max-age=60' } })
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    const wait = secondsToWait(request, 'intro-speech', CAPS)
    if (wait > 0) throw new IntroError(wait > 60 ? 'You have listened a lot today. Try again tomorrow, or record your own voice' : 'That is a lot of tries. Wait a little and listen again', 429)
    const sound = await readIntroAloud(body?.text, body?.voice)
    return new Response(sound, {
      headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': String(sound.length), 'Cache-Control': 'private, no-store' },
    })
  } catch (error) {
    if (!(error instanceof IntroError)) console.error('[INTRO_SPEECH_ERROR]:', error.message)
    return NextResponse.json(
      { success: false, error: error instanceof IntroError ? error.message : 'Could not read that aloud' },
      { status: error instanceof IntroError ? error.status : 500 },
    )
  }
}
