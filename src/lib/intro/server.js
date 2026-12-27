/**
 * @file lib/intro/server.js
 * @description Talking intros: reading one for a profile, saving one that a wallet signed, and
 * reading a text aloud with Hup's own voices. The server makes the sound of those voices itself, so
 * "AI voice" and "Own voice" on a profile are always what they say. Server-only.
 */

import {
  ACCENT_LIGHT,
  DEVICE_VOICE,
  INTRO_BASES,
  INTRO_MAX_LENGTH,
  INTRO_MAX_SECONDS,
  INTRO_RECORDING_MAX_BYTES,
  INTRO_VOICES,
  OWN_VOICE,
} from '@/config/intro'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { readMp3 } from '@/lib/mp3'
import { listVoices, speakText } from '@/lib/speechEngine'
import { cleanIntroText, fingerprintOf, IntroError, introMessage, readIntroClaim } from './claim'
import { textTake } from './take'

// A recording is cut off at the limit, but its file is always a little longer than its sound
const SLACK_SECONDS = 0.6
const SHORTEST_SECONDS = 1

// --- Voices ---

// Each reading is a second or two of work for the whole server
const MOST_AT_ONCE = 2
const KEPT_READINGS = 40
let running = 0
// What was heard while editing is what gets saved, instead of a second reading of the same text
const readings = new Map()

/** Hup's voices that are installed on this deployment. */
export const introVoices = () => {
  const installed = new Set(listVoices().map(({ id }) => id))
  return INTRO_VOICES.filter(({ id }) => installed.has(id))
}

/**
 * A text read by one of Hup's voices.
 * @returns {Promise<Buffer>} MP3
 */
export async function readIntroAloud(value, voice) {
  const text = cleanIntroText(value)
  if (!text) throw new IntroError('Write what your intro should say')
  if (text.length > INTRO_MAX_LENGTH) throw new IntroError(`Keep it under ${INTRO_MAX_LENGTH} characters`)
  if (!introVoices().some(({ id }) => id === voice)) throw new IntroError('That voice is not available right now', 503)

  const key = `${voice} ${text}`
  if (readings.has(key)) return readings.get(key)
  if (running >= MOST_AT_ONCE) throw new IntroError('Hup’s voices are busy. Try again in a moment', 503)

  running += 1
  try {
    const sound = await speakText(text, voice)
    readings.set(key, sound)
    if (readings.size > KEPT_READINGS) readings.delete(readings.keys().next().value)
    return sound
  } catch (error) {
    console.error('[INTRO_SPEECH]:', error?.message ?? error)
    throw new IntroError('The voice could not read that. Try again', 502)
  } finally {
    running -= 1
  }
}

// --- Reading ---

const shape = (row) => ({
  text: row.content,
  voice: row.voice,
  // The path alone: it is served by whichever address the page is on
  recording: row.recording ? new URL(row.recording).pathname : null,
  seconds: Number(row.seconds),
  locale: row.locale,
  light: row.light,
  base: row.base,
  updatedAt: Number(row.updated_at),
})

const readRow = async (db, address) => {
  const [rows] = await db.execute('SELECT * FROM user_intros WHERE wallet_address = ?', [address])
  return rows[0] ?? null
}

/** A wallet's intro, or null. */
export async function readIntro(db, address) {
  const owner = normalizeAddress(address)
  if (!isEvmAddress(owner)) return null
  const row = await readRow(db, owner)
  return row && shape(row)
}

// --- Saving ---

const checkSound = async (recording, fingerprint) => {
  if (!recording?.length) throw new IntroError('Record your intro first')
  if (recording.length > INTRO_RECORDING_MAX_BYTES) throw new IntroError('That recording is too large', 413)
  if ((await fingerprintOf(recording)) !== fingerprint) throw new IntroError('The recording is not the one that was signed')
  return recording
}

const lengthOf = (sound) => {
  const seconds = readMp3(sound)?.seconds
  if (!seconds) throw new IntroError('That recording could not be read')
  if (seconds < SHORTEST_SECONDS) throw new IntroError('That is too short to be an intro')
  if (seconds > INTRO_MAX_SECONDS + SLACK_SECONDS) {
    throw new IntroError(`That takes ${Math.round(seconds)} seconds. Keep it under ${INTRO_MAX_SECONDS}`)
  }
  return seconds
}

/** Takes a wallet's intro down, its recording with it. True when there was one. */
export async function removeIntro(db, address, { discard }) {
  const owner = normalizeAddress(address)
  const row = await readRow(db, owner)
  if (!row) return false
  await db.execute('DELETE FROM user_intros WHERE wallet_address = ?', [owner])
  if (row.recording) await discard(row.recording).catch((error) => console.error('[INTRO_DISCARD]:', error.message))
  return true
}

/**
 * Saves the signed intro, or takes it down.
 * @param {Object} db
 * @param {Object} body The signed request (claim.js).
 * @param {Buffer|null} recording The MP3 that came with it.
 * @param {Object} outside What is not this file's own, handed in so it can be tried without them.
 * @param {Function} outside.verifySignature lib/walletSignature's verifyWalletSignature.
 * @param {Function} outside.moderate lib/moderation's moderateContent.
 * @param {Function} outside.readPremium lib/premiumServer's readPremium.
 * @param {(sound: Buffer) => Promise<string>} outside.store Puts an MP3 in Hup's storage.
 * @param {(uri: string) => Promise<void>} outside.discard Deletes it from there.
 * @returns {Promise<Object|null>} The intro as a profile carries it.
 */
export async function saveIntro(db, body, recording, { verifySignature, moderate, readPremium, store, discard }) {
  const claim = readIntroClaim(body)
  const { address, intro } = claim
  if (!(await verifySignature(address, introMessage(claim), claim.signature, { chainId: claim.chainId }))) {
    throw new IntroError('Signature does not match this wallet', 401)
  }
  // Used up before any work is done for it, so one signature cannot ask for the same work again
  const [used] = await db.execute('DELETE FROM nonces WHERE nonce = ? AND wallet_address = ? AND expires_at > NOW()', [claim.nonce, address])
  if (!used.affectedRows) throw new IntroError('That request has expired. Try again')

  if (!intro) {
    await removeIntro(db, address, { discard })
    return null
  }

  const before = await readRow(db, address)
  const base = INTRO_BASES.find(({ id }) => id === intro.base)
  // What a member chose stays theirs when Premium ends; only choosing it anew takes Premium
  const wantsPremium = (base.premium && before?.base !== intro.base) || (intro.light === ACCENT_LIGHT && before?.light !== ACCENT_LIGHT)
  if (wantsPremium && !(await readPremium(address)).premium) {
    throw new IntroError('That look comes with Hup Premium', 403)
  }

  const verdict = await moderate({ elements: [{ type: 'text', data: { text: intro.text } }] })
  if (verdict?.flagged || verdict?.blocked) throw new IntroError('Hup cannot publish these words. Change them and try again', 422)

  let sound = null
  if (intro.voice === OWN_VOICE) sound = await checkSound(recording, intro.fingerprint)
  else if (intro.voice !== DEVICE_VOICE) sound = await readIntroAloud(intro.text, intro.voice)
  const seconds = sound ? lengthOf(sound) : textTake(intro.text).seconds
  if (seconds > INTRO_MAX_SECONDS + SLACK_SECONDS) throw new IntroError(`Keep it under ${INTRO_MAX_SECONDS} seconds`)

  const uri = sound && (await store(sound))
  try {
    await db.execute(
      `INSERT INTO user_intros (wallet_address, content, voice, recording, seconds, locale, light, base, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE content = VALUES(content), voice = VALUES(voice), recording = VALUES(recording),
         seconds = VALUES(seconds), locale = VALUES(locale), light = VALUES(light), base = VALUES(base), updated_at = VALUES(updated_at)`,
      [address, intro.text, intro.voice, uri, seconds.toFixed(1), intro.locale, intro.light, intro.base, Math.floor(Date.now() / 1000)],
    )
  } catch (error) {
    if (uri) await discard(uri).catch(() => {})
    throw error
  }
  if (before?.recording) await discard(before.recording).catch((error) => console.error('[INTRO_DISCARD]:', error.message))

  return readIntro(db, address)
}
