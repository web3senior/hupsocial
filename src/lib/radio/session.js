/**
 * @file lib/radio/session.js
 * @description HMAC-signed bearer token for managing radio stations. Server-only.
 *
 * A wallet signs once (radioSessionMessage in lib/radio/shared.js) and every upload, reorder and
 * settings change after that carries the token instead of a fresh signature. Same format as
 * lib/scheduleSession.js, with its own scope so neither token passes for the other.
 */

import crypto from 'crypto'
import { normalizeAddress } from '@/lib/address'

const SESSION_TTL_S = 7 * 24 * 60 * 60
const SCOPE = 'radio'

const getSecret = () => {
  const secret = process.env.CHAT_SESSION_SECRET || process.env.EMAIL_AUTH_SECRET
  if (!secret) throw new Error('CHAT_SESSION_SECRET is not set')
  return secret
}

const sign = (payload) => crypto.createHmac('sha256', getSecret()).update(`${SCOPE}:${payload}`).digest('base64url')

/** @returns {string} opaque bearer token */
export const mintRadioToken = (address) => {
  const payload = Buffer.from(
    JSON.stringify({ address: normalizeAddress(address), scope: SCOPE, exp: Math.floor(Date.now() / 1000) + SESSION_TTL_S }),
  ).toString('base64url')
  return `${payload}.${sign(payload)}`
}

/** @returns {string|null} the lowercase wallet the token was minted for */
export const verifyRadioToken = (token) => {
  if (!token || typeof token !== 'string') return null
  const [payload, signature] = token.split('.')
  if (!payload || !signature) return null

  const expected = Buffer.from(sign(payload))
  const given = Buffer.from(signature)
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null

  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString())
    if (data.scope !== SCOPE || !data.address || !data.exp || data.exp * 1000 < Date.now()) return null
    return normalizeAddress(data.address)
  } catch {
    return null
  }
}

/** The wallet behind an `Authorization: Bearer` header, or null. */
export const radioAddressFromRequest = (request) => {
  const header = request.headers.get('authorization') || ''
  return verifyRadioToken(header.startsWith('Bearer ') ? header.slice(7).trim() : null)
}
