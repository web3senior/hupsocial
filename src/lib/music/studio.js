/**
 * @file lib/music/studio.js
 * @description What Hup buys from others to make a song, all through AIML API: the words and the check
 * of them from a language model, and the song itself from a music model. Server-only.
 */

import { SONG_TITLE_MAX, SONG_WORDS_MAX } from '@/config/music'
import { createModelClient, streamRound } from '@/lib/hupiModel'
import { MusicError } from '@/lib/music/error'
import { CHECKER_RULES, WRITER_RULES, readWriting, writerRequest } from '@/lib/music/prompt'

// Writes and judges better than the small model behind Hupi, for a fraction of a cent
const WRITER_MODEL = 'openai/gpt-5.4-mini'
const WRITER_TIMEOUT_MS = 45_000

// The orders for the models people can pick (SONG_MODELS in config/music.js)
const SONG_ORDERS = {
  'lyria-4': (prompt) => ({ model: 'google/lyria-4', prompt }),
}
const SONG_URL = 'https://api.aimlapi.com/v2/generate/audio'
// The order is answered when the song is done, which takes about 20 seconds and sometimes minutes
const ORDER_TIMEOUT_MS = 5 * 60_000
const ASK_TIMEOUT_MS = 30_000
const DOWNLOAD_TIMEOUT_MS = 60_000
const LARGEST_SONG = 30 * 1024 * 1024

/** Whether songs can be made on this deployment at all. */
export const studioIsReady = () => Boolean(process.env.AIMLAPI_API_KEY)

// --- Words ---

const askWriter = async (rules, request, maxCompletionTokens) => {
  const writer = createModelClient()
  if (!writer) throw new MusicError('Songs cannot be made on this Hup yet', 503)
  try {
    const { text } = await streamRound({
      client: writer.client,
      model: WRITER_MODEL,
      messages: [
        { role: 'system', content: rules },
        { role: 'user', content: request },
      ],
      signal: AbortSignal.timeout(WRITER_TIMEOUT_MS),
      onText: () => {},
      maxCompletionTokens,
    })
    return text.trim()
  } catch (error) {
    console.error('[MUSIC_WRITER]:', error?.message ?? error)
    throw new MusicError('The songwriter is busy. Try again in a moment', 503)
  }
}

/**
 * Words for a song, to be read and changed before anything is made.
 * @returns {Promise<{ title: string, words: string }>}
 */
export const writeWords = async (wish, artist) => {
  const writing = readWriting(await askWriter(WRITER_RULES, writerRequest(wish, artist), 2000))
  if (!writing) throw new MusicError('The songwriter had no good idea this time. Try again', 502)
  return { title: Array.from(writing.title).slice(0, SONG_TITLE_MAX).join(''), words: Array.from(writing.words).slice(0, SONG_WORDS_MAX).join('') }
}

const REFUSALS = {
  SINGER: 'That names a real singer or band, or comes close to one. Hup’s artists have a name and a sound of their own',
  LYRICS: 'These look like the words of a song that already exists. Write your own, or let Hup write them',
}

/** Refuses real musicians’ names and other people’s lyrics. */
export const checkOriginal = async (text) => {
  const verdict = /[A-Z]+/.exec((await askWriter(CHECKER_RULES, text, 600)).toUpperCase())?.[0]
  if (REFUSALS[verdict]) throw new MusicError(REFUSALS[verdict], 422)
  // Anything but a clear yes is no answer, and nothing is made without one
  if (verdict !== 'OK') throw new MusicError('This could not be checked just now. Try again in a moment', 503)
}

// --- Songs ---

/** Something the music model said no to. `free`: it charged nothing. */
export class StudioError extends Error {
  constructor(message, { free = false } = {}) {
    super(message)
    this.free = free
  }
}

const BUSY = 'The music model is busy. Try again in a few minutes'
const UNSUNG = 'The music model would not sing this. Change the words and try again'

const saysNo = (status, said) => {
  if (status === 401 || status === 402 || status === 403) return new StudioError('Songs cannot be made right now. The Hup team has to look at this', { free: true })
  if (/safety|policy|prohibit|blocked|moderat|sensitive|copyright/i.test(said) || status === 400 || status === 422) return new StudioError(UNSUNG, { free: true })
  return new StudioError(BUSY, { free: true })
}

const callStudio = async (url, init, timeout) => {
  let response
  try {
    response = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${process.env.AIMLAPI_API_KEY}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(timeout),
    })
  } catch (error) {
    // It may well have been made and charged: nobody was left to hear so
    console.error('[MUSIC_STUDIO]:', error?.message ?? error)
    throw new StudioError(BUSY)
  }
  const body = await response.json().catch(() => null)
  const failed = !response.ok || Boolean(body?.error) || /fail|error|cancel/i.test(body?.status ?? '')
  if (failed || !body) {
    const said = JSON.stringify(body?.error ?? body?.message ?? body ?? '').slice(0, 400)
    console.error('[MUSIC_STUDIO]:', response.status, said)
    throw saysNo(response.status, said)
  }
  return { id: typeof body.id === 'string' ? body.id : null, url: body.audio_file?.url ?? null }
}

/**
 * Orders a song. This is what costs money.
 * @param {string} model One of SONG_MODELS, by its id.
 * @param {string} prompt
 * @returns {Promise<{ id: string|null, url: string|null }>} No `url` yet: ask for it by its id.
 */
export const orderSong = async (model, prompt) => {
  const orderFor = SONG_ORDERS[model]
  if (!orderFor) throw new StudioError('Songs are not made with this music model any more. Pick another one', { free: true })
  return callStudio(SONG_URL, { method: 'POST', body: JSON.stringify(orderFor(prompt)) }, ORDER_TIMEOUT_MS)
}

/** Asks for a song ordered before. */
export const askForSong = (id) => callStudio(`${SONG_URL}?generation_id=${encodeURIComponent(id)}`, {}, ASK_TIMEOUT_MS)

/** The finished song's MP3. */
export const fetchSong = async (url) => {
  try {
    if (new URL(url).protocol !== 'https:') throw new Error('not https')
    const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
    if (!response.ok || Number(response.headers.get('content-length')) > LARGEST_SONG) throw new Error(`answered ${response.status}`)
    const song = Buffer.from(await response.arrayBuffer())
    if (!song.length || song.length > LARGEST_SONG) throw new Error(`${song.length} bytes`)
    return song
  } catch (error) {
    console.error('[MUSIC_DOWNLOAD]:', error?.message ?? error)
    throw new StudioError('The song was made but could not be fetched. Try again')
  }
}
