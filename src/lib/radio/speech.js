/**
 * @file lib/radio/speech.js
 * @description Text to speech for station owners: a typed script read aloud by Hup's own voices
 * (lib/speechEngine.js). The MP3 goes back to the owner to preview; adding it to the playlist is an
 * ordinary upload, so it plays and counts against the station's space like any other track.
 * Server-only.
 */

import { RADIO_SPEECH_CHARS_PER_DAY, RADIO_SPEECH_MAX_CHARS } from '@/config/radio'
import { ownedStation, RadioError, requireFreq } from '@/lib/radio/server'
import { listVoices, speakText, VoicesSpentError } from '@/lib/speechEngine'

const DAY_MS = 24 * 60 * 60 * 1000
const characters = new Intl.NumberFormat('en')

// --- Limits ---

// What each owner had read lately. Per process, so a restart forgets it
const recent = new Map()

const readLately = (owner) => {
  const clips = (recent.get(owner) ?? []).filter(({ at }) => Date.now() - at < DAY_MS)
  if (clips.length) recent.set(owner, clips)
  else recent.delete(owner)
  return clips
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

  const voices = listVoices()
  const voice = voices.find((entry) => entry.id === String(body?.voice ?? ''))
  if (!voices.length) throw new RadioError('Text to speech is not set up on this deployment', 503)
  if (!voice) throw new RadioError('Pick one of the voices')

  const clips = readLately(station.owner)
  const left = RADIO_SPEECH_CHARS_PER_DAY - clips.reduce((sum, { length }) => sum + length, 0)
  if (text.length > left) {
    throw new RadioError(
      left > 0
        ? `You have ${characters.format(left)} characters left for today. Make it shorter, or try again tomorrow`
        : `The voices read up to ${characters.format(RADIO_SPEECH_CHARS_PER_DAY)} characters a day for you. Try again tomorrow`,
      429,
    )
  }

  // Counted before it is read, so that asking twice at once does not get past the limit
  const clip = { at: Date.now(), length: text.length }
  recent.set(station.owner, [...clips, clip])
  try {
    return await speakText(text, voice.id, 'radio')
  } catch (error) {
    clip.length = 0
    if (error instanceof VoicesSpentError) throw new RadioError(`${error.message}. Try again tomorrow`, 503)
    console.error('[RADIO_SPEECH]:', error?.message ?? error)
    throw new RadioError('The voice could not read that, try again', 502)
  }
}
