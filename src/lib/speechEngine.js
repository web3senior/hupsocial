/**
 * @file lib/speechEngine.js
 * @description Hup's own reading voices: a text to an MP3, bought from AIML API with the key that songs
 * are made with. Shared by Hup Radio (lib/radio/speech.js) and talking intros (lib/intro/server.js),
 * which each set their own limits for a person. What a day may cost Hup is counted here. Server-only.
 */

import { HUP_VOICES, VOICE_CHARACTERS_A_DAY } from '@/config/voices'
import { readMp3 } from '@/lib/mp3'

const SPEECH_URL = 'https://api.aimlapi.com/v1/tts'
const MODEL = 'elevenlabs/eleven_v4_turbo'
// The voices of the model, by the ids in config/voices.js
const VOICE_NAMES = { brian: 'Brian', sarah: 'Sarah', george: 'George', jessica: 'Jessica', liam: 'Liam', alice: 'Alice' }
// 64 kbit/s is plenty for one voice, and small enough to sit in a playlist
const FORMAT = 'mp3_44100_64'
const READING_TIMEOUT_MS = 60_000
const DOWNLOAD_TIMEOUT_MS = 20_000
const LARGEST_SOUND = 10 * 1024 * 1024
const DAY_MS = 24 * 60 * 60 * 1000

/** Nothing is wrong, but Hup has read enough for today. */
export class VoicesSpentError extends Error {}

/** The voices this deployment can read with: none without a key. */
export const listVoices = () => (process.env.AIMLAPI_API_KEY ? HUP_VOICES : [])

// --- What a day may cost ---

// In memory: a restart starts the day anew, so this is a brake and not an exact account
const days = (globalThis.__hupVoiceDays ??= new Map())

const spend = (use, characters) => {
  const now = Date.now()
  const last = days.get(use)
  const day = last && now - last.start < DAY_MS ? last : { start: now, characters: 0 }
  if (day.characters + characters > VOICE_CHARACTERS_A_DAY[use]) throw new VoicesSpentError('Hup’s voices have read enough for today')
  day.characters += characters
  days.set(use, day)
  return () => {
    day.characters -= characters
  }
}

// --- Reading ---

const orderReading = async (text, voice) => {
  const response = await fetch(SPEECH_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.AIMLAPI_API_KEY}`, 'Content-Type': 'application/json' },
    // Left out, `stream` is on for this model
    body: JSON.stringify({ model: MODEL, voice: VOICE_NAMES[voice], text, output_format: FORMAT, stream: false }),
    signal: AbortSignal.timeout(READING_TIMEOUT_MS),
  })
  const body = await response.json().catch(() => null)
  const url = body?.audio?.url
  if (!response.ok || !url) throw new Error(`AIML answered ${response.status}: ${JSON.stringify(body?.error ?? body?.message ?? '').slice(0, 300)}`)
  if (new URL(url).protocol !== 'https:') throw new Error('The sound is not at a safe address')
  return url
}

const download = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
  if (!response.ok || Number(response.headers.get('content-length')) > LARGEST_SOUND) throw new Error(`The sound answered ${response.status}`)
  const sound = Buffer.from(await response.arrayBuffer())
  if (sound.length > LARGEST_SOUND || !readMp3(sound)) throw new Error('What came back is not an MP3')
  return sound
}

/**
 * Reads a text aloud. This is what costs money. Limits for a person, and the wording, are the caller's.
 * @param {string} text
 * @param {string} voice An id from listVoices().
 * @param {'intro'|'radio'} use Whose day it is counted in.
 * @returns {Promise<Buffer>} MP3
 * @throws {VoicesSpentError} When today's reading is used up.
 */
export async function speakText(text, voice, use) {
  if (!listVoices().some(({ id }) => id === voice)) throw new Error('Unknown voice')
  const giveBack = spend(use, text.length)
  let url
  try {
    url = await orderReading(text, voice)
  } catch (error) {
    // Refused or never answered, so as good as never charged
    giveBack()
    throw error
  }
  return download(url)
}
