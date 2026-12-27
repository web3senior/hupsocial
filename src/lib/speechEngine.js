/**
 * @file lib/speechEngine.js
 * @description Hup's own reading voices: a text to an MP3 by a local engine such as Piper, free and
 * run on Hup's server. Shared by Hup Radio (lib/radio/speech.js) and talking intros
 * (lib/intro/server.js), which each set their own limits. Server-only.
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

const COMMAND_TIMEOUT_MS = 120_000
const MP3_KBPS = 64
const ENCODE_BLOCK = 1152
// fa-amir.onnx or Piper's own en_US-amy-medium.onnx
const VOICE_FILE = /^([a-z]{2,3})(?:_([A-Z]{2}))?(?:-([a-z0-9_-]+))?\.onnx$/
const VOICES_TTL_MS = 60_000

/** Whether an engine is set up on this deployment. */
export const hasSpeechEngine = () => Boolean(voiceCommand())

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

/**
 * Reads a text aloud. Throws when the engine fails; limits and wording are the caller's.
 * @param {string} text
 * @param {string} voice An id from listVoices(): only a name read from the voices folder may reach the command line.
 * @returns {Promise<Buffer>} MP3
 */
export async function speakText(text, voice) {
  if (!listVoices().some(({ id }) => id === voice)) throw new Error('Unknown voice')

  const out = path.join(os.tmpdir(), `hup-speech-${crypto.randomUUID()}.wav`)
  const [file, ...args] = splitCommand(voiceCommand()).map((part) => part.replaceAll('{out}', out).replaceAll('{voice}', voice))
  try {
    // The text goes in on stdin, never on the command line
    await run(file, args, `${text}\n`)
    const audio = wavToMp3(await fs.readFile(out))
    if (!audio.length) throw new Error('The voice engine returned no audio')
    return audio
  } finally {
    await fs.rm(out, { force: true })
  }
}
