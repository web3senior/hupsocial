/**
 * @file lib/intro/claim.js
 * @description What a wallet signs to put an intro on its profile or take it off, and what the server
 * takes as such a request. Shared by the editor and the route, so both build the same message.
 */

import {
  ACCENT_LIGHT,
  DEVICE_VOICE,
  INTRO_BASES,
  INTRO_LIGHTS,
  INTRO_MAX_LENGTH,
  OWN_VOICE,
} from '@/config/intro'
import { HUP_VOICES } from '@/config/voices'
import { isEvmAddress, normalizeAddress } from '@/lib/address'

const MAX_SIGNATURE_AGE_MS = 5 * 60_000
const VOICES = [OWN_VOICE, DEVICE_VOICE, ...HUP_VOICES.map(({ id }) => id)]
const LIGHTS = [ACCENT_LIGHT, ...INTRO_LIGHTS.map(({ id }) => id)]
const BASES = INTRO_BASES.map(({ id }) => id)

export class IntroError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

/** A text the way it is signed and kept: one paragraph, without signs that turn it around. */
export const cleanIntroText = (text) =>
  String(text ?? '')
    .normalize('NFC')
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim()

/**
 * A browser's language tag the way an intro keeps it: the language, and its country if it names one.
 * Browsers also say en-us, en-001, es-419 or zh-Hant-TW.
 */
export const introLocale = (tag) => {
  try {
    const { language, region } = new Intl.Locale(tag)
    return /^[A-Z]{2}$/.test(region ?? '') ? `${language}-${region}` : language
  } catch {
    return 'en-US'
  }
}

/** What a recording is known by in the signature: the SHA-256 of its bytes. */
export const fingerprintOf = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('')

/**
 * @param {Object} claim
 * @param {string} claim.address
 * @param {Object|null} claim.intro Null takes the intro down.
 */
export const introMessage = ({ address, intro, nonce, issuedAt }) =>
  [
    intro ? 'Put this intro on my Hup profile' : 'Take the intro off my Hup profile',
    '',
    `Wallet: ${normalizeAddress(address)}`,
    ...(intro
      ? [
          `It says: ${intro.text}`,
          `Voice: ${intro.voice}`,
          ...(intro.voice === OWN_VOICE ? [`Recording: ${intro.fingerprint}`] : []),
          `Language: ${intro.locale}`,
          `Light: ${intro.light}`,
          `Base: ${intro.base}`,
        ]
      : []),
    `Nonce: ${nonce}`,
    `Timestamp: ${issuedAt}`,
  ].join('\n')

const readChoices = (intro) => {
  const text = cleanIntroText(intro?.text)
  if (!text) throw new IntroError('Write what your intro should say')
  if (text !== intro.text) throw new IntroError('That text could not be read')
  if (text.length > INTRO_MAX_LENGTH) throw new IntroError(`Keep it under ${INTRO_MAX_LENGTH} characters`)
  const { voice, light, base, locale, fingerprint } = intro
  if (!VOICES.includes(voice)) throw new IntroError('Pick one of the voices')
  if (!LIGHTS.includes(light) || !BASES.includes(base)) throw new IntroError('Pick one of the lights and bases')
  if (typeof locale !== 'string' || !/^[a-z]{2,3}(-[A-Z]{2})?$/.test(locale)) throw new IntroError('A language is required')
  if (voice === OWN_VOICE && !/^[a-f0-9]{64}$/.test(fingerprint)) throw new IntroError('Record your intro first')
  return { text, voice, light, base, locale, ...(voice === OWN_VOICE && { fingerprint }) }
}

/** The request behind a signature, checked. Whether the signature is real is the server's to find out. */
export const readIntroClaim = (body, now = Date.now()) => {
  const address = normalizeAddress(body?.address)
  if (!isEvmAddress(address)) throw new IntroError('A valid wallet address is required')
  const { signature, nonce, issuedAt, chainId } = body
  if (
    typeof signature !== 'string' || !signature || signature.length > 16_384 ||
    typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce) ||
    !Number.isSafeInteger(issuedAt) || Math.abs(now - issuedAt) > MAX_SIGNATURE_AGE_MS
  ) {
    throw new IntroError('A recent wallet signature is required')
  }
  return { address, intro: body.intro === null ? null : readChoices(body.intro), signature, nonce, issuedAt, chainId }
}
