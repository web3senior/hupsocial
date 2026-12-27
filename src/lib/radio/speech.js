/**
 * @file lib/radio/speech.js
 * @description Text to speech for station owners: a typed script read aloud by Hup's own voices
 * (lib/speechEngine.js). The MP3 goes back to the owner to preview; adding it to the playlist is an
 * ordinary upload, so it plays and counts against the station's space like any other track.
 * Server-only.
 */

import { RADIO_SPEECH_MAX_CHARS, RADIO_SPEECH_PER_HOUR } from '@/config/radio'
import { ownedStation, RadioError, requireFreq } from '@/lib/radio/server'
import { hasSpeechEngine, listVoices, speakText } from '@/lib/speechEngine'

const HOUR_MS = 60 * 60 * 1000

// --- Limits ---

// Per process: each clip is seconds of server CPU, so one owner cannot keep the engine busy
const recent = new Map()

const allowGeneration = (owner) => {
  const now = Date.now()
  const times = (recent.get(owner) ?? []).filter((at) => now - at < HOUR_MS)
  const allowed = times.length < RADIO_SPEECH_PER_HOUR
  if (allowed) times.push(now)
  recent.set(owner, times)
  return allowed
}

// --- Logic ---

/**
 * @param {string} address the signed-in owner
 * @param {string|number} value the frequency
 * @param {{text?: string, voice?: string}} body
 * @returns {Promise<Buffer>} MP3
 */
export async function speakForStation(address, value, body) {
  const freq = requireFreq(value)
  const station = await ownedStation(address, freq)

  const text = String(body?.text ?? '')
    .replace(/\r\n?/g, '\n')
    .trim()
  if (!text) throw new RadioError('Write what the voice should say')
  if (text.length > RADIO_SPEECH_MAX_CHARS) throw new RadioError(`Keep it under ${RADIO_SPEECH_MAX_CHARS} characters`, 413)

  const voice = listVoices().find((entry) => entry.id === String(body?.voice ?? ''))
  if (!hasSpeechEngine()) throw new RadioError('Text to speech is not set up on this deployment', 503)
  if (!voice) throw new RadioError('Pick one of the voices')

  if (!allowGeneration(station.owner)) {
    throw new RadioError(`You can make up to ${RADIO_SPEECH_PER_HOUR} voice clips an hour, try again later`, 429)
  }

  try {
    return await speakText(text, voice.id)
  } catch (error) {
    console.error('[RADIO_SPEECH]:', error?.message ?? error)
    throw new RadioError('The voice could not read that, try again', 502)
  }
}
