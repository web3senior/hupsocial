/**
 * @file lib/dm/dmServer.js
 * @description Server side of private messages: checking that a conversation key signed a
 * request, the caps a request has to fit under, and the one shape a message row leaves in.
 *
 * Nothing here reads a wallet session, a cookie or a chat token, and nothing writes an IP down.
 * The messages tables hold topics and derived keys; see deploy/migrations for why that matters.
 */

import { createHash } from 'node:crypto'
import { ethers } from 'ethers'
import { NextResponse } from 'next/server'
import { hasTable } from '@/lib/schema'
import { DM_CAPS, createLimiter } from '@/lib/dm/dmLimits'
import { DM_ENVELOPE_MAX_CHARS, DM_SIGNATURE_MAX_AGE_MS, DM_TOPICS_MAX, KEY_ADDRESS_PATTERN, TOPIC_PATTERN, dmActionMessage } from '@/lib/dm/dmSignature'

export const NO_STORE = { 'Cache-Control': 'no-store' }

export const dmError = (error, status, extra = {}) => NextResponse.json({ success: false, error }, { status, headers: { ...NO_STORE, ...extra } })

/** A 503 until the migration has been run; null once the tables are there. */
export async function dmUnavailable() {
  return (await hasTable('dm_messages')) ? null : dmError('Messages are not set up on this server yet', 503)
}

// --- Signatures ---

/**
 * Whether `signer` signed this action just now.
 * @param {{action: string, fields: Array<string|number>, issuedAt: unknown, signature: unknown, signer: unknown}} claim
 * @returns {string|null} The signing key, lowercase, or null.
 */
export function verifyDmAction({ action, fields, issuedAt, signature, signer }) {
  const at = Number(issuedAt)
  const key = typeof signer === 'string' ? signer.toLowerCase() : ''
  if (!KEY_ADDRESS_PATTERN.test(key) || typeof signature !== 'string' || !Number.isFinite(at)) return null
  if (Math.abs(Date.now() - at) > DM_SIGNATURE_MAX_AGE_MS) return null
  try {
    return ethers.verifyMessage(dmActionMessage(action, fields, at), signature).toLowerCase() === key ? key : null
  } catch {
    return null
  }
}

// --- Limits ---

const limiter = globalThis.__hupDmLimiter ?? createLimiter()
globalThis.__hupDmLimiter = limiter

/* Read for the limiter only and never stored. The first hop is the client as the proxy saw it. */
const clientIp = (request) => request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || null

/**
 * Counts a request against every cap of its kind.
 * @param {keyof DM_CAPS} kind
 * @param {Request} request
 * @param {string|null} [key] The conversation key that signed it, once verified.
 * @returns {NextResponse|null} A 429 (the caller is over a cap) or 503 (the instance is), else null.
 */
export function dmOverLimit(kind, request, key = null) {
  const caps = DM_CAPS[kind]
  const checks = [
    [caps.all && `all:${kind}`, caps.all, 503, 'Messages are busy right now. Try again later'],
    [clientIp(request) && `ip:${kind}:${clientIp(request)}`, caps.ip, 429, 'Slow down a little'],
    [key && `key:${kind}:${key}`, caps.key, 429, 'Slow down a little'],
  ]
  for (const [id, cap, status, message] of checks) {
    const waitMs = limiter.hit(id || null, cap)
    if (waitMs > 0) return dmError(message, status, { 'Retry-After': String(Math.max(1, Math.ceil(waitMs / 1000))) })
  }
  return null
}

// --- Inputs ---

export const topicFrom = (raw) => (typeof raw === 'string' && TOPIC_PATTERN.test(raw.toLowerCase()) ? raw.toLowerCase() : null)

/** @returns {string[]|null} Distinct topics, or null when the list is empty, too long or malformed. */
export function topicsFrom(raw) {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : []
  const topics = [...new Set(list.map(topicFrom))]
  if (!topics.length || topics.length > DM_TOPICS_MAX || topics.includes(null)) return null
  return topics
}

export const positiveId = (raw) => {
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 ? id : 0
}

/**
 * A sealed envelope as a request carries it: the JSON string that is stored, held to its shape.
 * The server reads nothing inside it; the shape is checked so a row can only ever hold an envelope.
 * @returns {{text: string, digest: string}|null}
 */
export function envelopeFrom(raw) {
  if (typeof raw !== 'string' || raw.length > DM_ENVELOPE_MAX_CHARS) return null
  try {
    const envelope = JSON.parse(raw)
    const sealed = envelope?.v === 1 && /^0x[0-9a-f]{24}$/.test(envelope.iv) && /^0x(?:[0-9a-f]{2}){17,}$/.test(envelope.ciphertext)
    if (!sealed || Object.keys(envelope).length !== 3) return null
  } catch {
    return null
  }
  return { text: raw, digest: createHash('sha256').update(raw).digest('hex') }
}

// --- Rows ---

export const DM_ROW = 'id, topic, sender_key, digest, envelope, created_at, edited_at'

/** @returns the browser shape of one live message row */
export const serializeDmRow = (row) => ({
  id: Number(row.id),
  topic: row.topic,
  senderKey: row.sender_key,
  digest: row.digest,
  envelope: row.envelope,
  createdAt: row.created_at,
  editedAt: row.edited_at,
})
