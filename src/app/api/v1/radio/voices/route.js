/**
 * @file api/v1/radio/voices/route.js
 * @description The voices that can read a station owner's text. An empty list
 * means text to speech is not set up on this deployment.
 */

import { radioFail, radioOk } from '@/lib/radio/http'
import { listVoices } from '@/lib/speechEngine'

export const runtime = 'nodejs'

export async function GET() {
  try {
    return radioOk({ voices: listVoices() })
  } catch (error) {
    return radioFail(error, 'RADIO_VOICES_ERROR', 'Could not list the voices')
  }
}
