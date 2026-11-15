/**
 * @file lib/radio/speech.js
 * @description Text to speech for station owners: a typed script read aloud by a local voice
 * engine such as Piper, free and run on Hup's own server. The MP3 goes back to the owner to
 * preview; adding it to the playlist is an ordinary upload, so it plays and counts against the
 * station's space like any other track. Server-only.
 *
 * Settings, from .env:
 *   RADIO_VOICE_COMMAND  e.g. /opt/piper/piper/piper --model /opt/piper/voices/{voice}.onnx --output_file {out}
 *   RADIO_VOICES_DIR     e.g. /opt/piper/voices   one file per voice, named <language>-<name>.onnx
 */

import { spawn } from 'child_process'
import { readdirSync } from 'fs'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import crypto from 'crypto'
import { Mp3Encoder } from '@breezystack/lamejs'
import { RADIO_SPEECH_MAX_CHARS, RADIO_SPEECH_PER_HOUR } from '@/config/radio'
import { ownedStation, RadioError, requireFreq } from '@/lib/radio/server'

const COMMAND_TIMEOUT_MS = 120_000
const HOUR_MS = 60 * 60 * 1000
const MP3_KBPS = 64
const ENCODE_BLOCK = 1152
// fa-amir.onnx or Piper's own en_US-amy-medium.onnx
const VOICE_FILE = /^([a-z]{2,3})(?:_([A-Z]{2}))?(?:-([a-z0-9_-]+))?\.onnx$/
const VOICES_TTL_MS = 60_000

const voiceCommand = () => (process.env.RADIO_VOICE_COMMAND || '').trim()
const voicesDir = () => process.env.RADIO_VOICES_DIR || ''

// --- Voices ---

let installed = { voices: [], readAt: 0 }

const capital = (word) => word.charAt(0).toUpperCase() + word.slice(1)

/**
 * The voices the engine has, read from its folder so adding one needs no restart.
 * @returns {Array<{id: string, language: string, name: string}>}
 */
export const listVoices = () => {
  if (!voiceCommand()) return []
  if (Date.now() - installed.readAt < VOICES_TTL_MS) return installed.voices

  let files = []
  try {
    files = readdirSync(voicesDir())
  } catch {
    files = []
  }
  const voices = files
    .map((file) => VOICE_FILE.exec(file))
    .filter(Boolean)
    .map(([file, language, region, name]) => ({
      id: file.slice(0, -'.onnx'.length),
      language: region ? `${language}-${region}` : language,
      name: capital((name || language).replace(/[-_]+/g, ' ')),
    }))
    .sort((a, b) => a.id.localeCompare(b.id))

  installed = { voices, readAt: Date.now() }
  return voices
}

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

// --- Engine ---

const splitCommand = (command) => (command.match(/"[^"]*"|\S+/g) || []).map((part) => part.replace(/^"|"$/g, ''))

const run = (file, args, input) =>
  new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true })
    let stderr = ''
    const timer = setTimeout(() => child.kill(), COMMAND_TIMEOUT_MS)
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk).slice(-400)
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`The voice engine stopped with code ${code}: ${stderr.trim().slice(-160)}`))
    })
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })

const readWav = (buffer) => {
  if (buffer.length < 44 || buffer.toString('latin1', 0, 4) !== 'RIFF' || buffer.toString('latin1', 8, 12) !== 'WAVE') {
    throw new Error('The voice engine did not write a WAV file')
  }
  let format = null
  let offset = 12
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('latin1', offset, offset + 4)
    const size = buffer.readUInt32LE(offset + 4)
    const start = offset + 8
    if (id === 'fmt ') {
      format = {
        encoding: buffer.readUInt16LE(start),
        channels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4),
        bits: buffer.readUInt16LE(start + 14),
      }
    } else if (id === 'data') {
      if (!format) break
      // A streamed WAV can claim a size it never filled
      return { ...format, data: buffer.subarray(start, Math.min(buffer.length, start + size)) }
    }
    offset = start + size + (size % 2)
  }
  throw new Error('The WAV file has no audio in it')
}

/** 16-bit PCM WAV to a mono MP3, small enough to sit in a playlist. */
const wavToMp3 = (wav) => {
  const { encoding, channels, sampleRate, bits, data } = readWav(wav)
  if (encoding !== 1 || bits !== 16 || channels < 1) throw new Error('Only 16-bit PCM WAV is supported')

  const frames = Math.floor(data.length / (2 * channels))
  const mono = new Int16Array(frames)
  // The first channel is the voice; a speaker has no stereo image to keep
  for (let index = 0; index < frames; index++) mono[index] = data.readInt16LE(index * 2 * channels)

  const encoder = new Mp3Encoder(1, sampleRate, MP3_KBPS)
  const parts = []
  for (let index = 0; index < mono.length; index += ENCODE_BLOCK) {
    const chunk = encoder.encodeBuffer(mono.subarray(index, index + ENCODE_BLOCK))
    if (chunk.length) parts.push(Buffer.from(chunk))
  }
  const tail = encoder.flush()
  if (tail.length) parts.push(Buffer.from(tail))
  return Buffer.concat(parts)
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

  // Only a name read from the voices folder ever reaches the command line
  const voice = listVoices().find((entry) => entry.id === String(body?.voice ?? ''))
  if (!voiceCommand()) throw new RadioError('Text to speech is not set up on this deployment', 503)
  if (!voice) throw new RadioError('Pick one of the voices')

  if (!allowGeneration(station.owner)) {
    throw new RadioError(`You can make up to ${RADIO_SPEECH_PER_HOUR} voice clips an hour, try again later`, 429)
  }

  const out = path.join(os.tmpdir(), `hup-radio-${crypto.randomUUID()}.wav`)
  const [file, ...args] = splitCommand(voiceCommand()).map((part) => part.replaceAll('{out}', out).replaceAll('{voice}', voice.id))
  try {
    // The text goes in on stdin, never on the command line
    await run(file, args, `${text}\n`)
    const audio = wavToMp3(await fs.readFile(out))
    if (!audio.length) throw new Error('The voice engine returned no audio')
    return audio
  } catch (error) {
    console.error('[RADIO_SPEECH]:', error?.message ?? error)
    throw new RadioError('The voice could not read that, try again', 502)
  } finally {
    await fs.rm(out, { force: true })
  }
}
