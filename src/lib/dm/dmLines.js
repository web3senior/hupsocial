/**
 * @file lib/dm/dmLines.js
 * @description Between a stored message row and a line the chat dock can draw. A row holds a
 * topic, a sender key and a sealed envelope; the line carries the opened text, the quote, and the attachment
 * as the dock's own line shape, so the public room and private messages share one renderer.
 *
 * What is sealed inside an envelope:
 *   { v, senderKey, body, gif, file: { key, iv, kind, name, mime, size, width, height, durationMs,
 *     waveform }, replyTo: { id, from: 'self'|'peer', body, gif, file: { name, image, voice } } }
 */

import { classifyChatFile, cleanFileName, voiceMetaFrom } from '@/lib/chatFiles'
import { BODY_MAX_CHARS, isGifUrl } from '@/lib/chatRows'
import { fetchDmMedia } from '@/lib/dm/dmApi'
import { DM_MEDIA_KEY_PATTERN } from '@/lib/dm/dmSignature'
import { isAuthentic, openBytes, openPayload } from '@/lib/dm/dmEnvelope'

export const PAYLOAD_VERSION = 1
const QUOTE_MAX_CHARS = 160

// --- Attachments ---

const side = (value) => (Number.isInteger(value) && value > 0 && value <= 20000 ? value : null)

/** A sealed attachment as its peer described it, held to the rules the public room applies. */
function describeFile(raw) {
  const sealedKey = typeof raw?.key === 'string' && DM_MEDIA_KEY_PATTERN.test(raw.key) ? raw.key : null
  if (!sealedKey || typeof raw.iv !== 'string' || !/^0x[0-9a-f]{24}$/i.test(raw.iv)) return null
  const checked = classifyChatFile({ name: raw.name, mime: raw.mime, size: raw.size }, { voice: raw.kind === 'voice' })
  // A file the room would not take is still the peer's to send: it shows as a plain download
  const safe = checked.error
    ? { kind: 'file', name: cleanFileName(raw.name) || 'file', mime: 'application/octet-stream', size: Number(raw.size) > 0 ? Number(raw.size) : 0 }
    : checked
  const voice = safe.kind === 'voice' ? voiceMetaFrom(raw) : null
  const kind = voice?.error ? 'file' : safe.kind
  return {
    // No public CID: the stored bytes are sealed, and nothing in the dock may link to them
    cid: null,
    sealedKey,
    iv: raw.iv,
    kind,
    name: safe.name,
    mime: safe.mime,
    size: safe.size,
    width: kind === 'image' ? side(raw.width) : null,
    height: kind === 'image' ? side(raw.height) : null,
    durationMs: kind === 'voice' ? voice.durationMs : null,
    waveform: kind === 'voice' ? voice.waveform : null,
    // The dock draws a picture or a player once its bytes are opened; until then, a plain chip
    image: false,
    voice: false,
    localUrl: null,
  }
}

const media = new Map()
const MEDIA_CACHE_MAX = 200

/** What this device just sent is already here in the clear; it is not fetched back and opened. */
export const rememberDmMedia = (sealedKey, url) => {
  if (media.size >= MEDIA_CACHE_MAX) media.delete(media.keys().next().value)
  media.set(sealedKey, Promise.resolve(url))
}

/**
 * An attachment's bytes, opened into an object URL that lasts the tab.
 * @param {{sealedKey: string, iv: string, mime: string}} file
 * @param {string} contentSeed The seed of the room it was sent in.
 * @returns {Promise<string>}
 */
export function openDmMedia(file, contentSeed) {
  if (!media.has(file.sealedKey)) {
    const opening = fetchDmMedia(file.sealedKey)
      .then((sealed) => openBytes(contentSeed, file.iv, sealed))
      .then((bytes) => URL.createObjectURL(new Blob([bytes], { type: file.mime || 'application/octet-stream' })))
    // A failed read is asked again next time, not remembered as the answer
    opening.catch(() => media.delete(file.sealedKey))
    if (media.size >= MEDIA_CACHE_MAX) media.delete(media.keys().next().value)
    media.set(file.sealedKey, opening)
  }
  return media.get(file.sealedKey)
}

/** Opens an attachment and hands it to the browser to save under its own name. */
export async function saveDmFile(file, contentSeed) {
  const url = await openDmMedia(file, contentSeed)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name || 'file'
  document.body.appendChild(link)
  link.click()
  link.remove()
}

// --- Lines ---

const quoteFrom = (raw, mine, me, peer) => {
  const id = Number(raw?.id)
  if (!Number.isSafeInteger(id) || id <= 0) return null
  // 'self' is whoever wrote the line that carries the quote
  const fromWriter = raw.from === 'self'
  return {
    id,
    sender: fromWriter === mine ? me : peer,
    body: typeof raw.body === 'string' ? raw.body.slice(0, QUOTE_MAX_CHARS) : '',
    gif: typeof raw.gif === 'string' && isGifUrl(raw.gif) ? raw.gif : null,
    file: raw.file ? { name: cleanFileName(raw.file.name) || 'file', image: Boolean(raw.file.image), voice: Boolean(raw.file.voice) } : null,
    deleted: false,
  }
}

/** The dock's line for an opened payload. */
export function toLine(row, payload, { room, me, peer, iv }) {
  const mine = row.senderKey === room.sender.address
  const file = describeFile(payload.file)
  const gif = typeof payload.gif === 'string' && isGifUrl(payload.gif) ? payload.gif : null
  return {
    id: row.id,
    topic: row.topic,
    // Changes when the line is edited, which is how a rewritten line is told from the one on screen
    digest: row.digest,
    iv,
    sender: mine ? me : peer,
    kind: file ? file.kind : gif ? 'gif' : 'text',
    body: typeof payload.body === 'string' ? payload.body.slice(0, BODY_MAX_CHARS) : '',
    gif: file ? null : gif,
    file,
    replyTo: quoteFrom(payload.replyTo, mine, me, peer),
    createdAt: row.createdAt,
    editedAt: row.editedAt,
    // Kept so an edit can reseal the same line with new text
    payload,
  }
}

/**
 * Opens one stored row. Null when its envelope does not open, or was not written by the key the
 * server says sent it: anyone can write into a topic, and such a row is simply not shown.
 * @param {{id: number, topic: string, senderKey: string, digest: string, envelope: string}} row
 * @param {Array<{topic: string, contentSeed: string, sender: {address: string}}>} rooms
 * @param {{me: string, peer: string}} parties
 */
export async function openRow(row, rooms, parties) {
  const room = rooms.find((entry) => entry.topic === row.topic)
  if (!room) return null
  try {
    const envelope = JSON.parse(row.envelope)
    const payload = await openPayload(room.contentSeed, room.topic, envelope)
    if (!payload || payload.v !== PAYLOAD_VERSION || !isAuthentic(payload, row.senderKey)) return null
    return toLine(row, payload, { room, iv: envelope.iv, ...parties })
  } catch {
    return null
  }
}

/** Opens a page of rows, a few at a time, keeping their order. */
export async function openRows(rows, rooms, parties) {
  const lines = new Array(rows.length)
  let next = 0
  const worker = async () => {
    while (next < rows.length) {
      const index = next++
      lines[index] = await openRow(rows[index], rooms, parties)
    }
  }
  await Promise.all(Array.from({ length: Math.min(6, rows.length) }, worker))
  return lines.filter(Boolean)
}

// --- Writing ---

/** What a line says in a quote or a list preview: its text, or a word for what it carries. */
export const lineSummary = (line) => {
  if (line.body) return line.body
  if (line.gif) return 'GIF'
  if (line.file) return line.file.kind === 'voice' ? 'Voice message' : line.file.kind === 'image' ? 'Photo' : line.file.name
  return ''
}

/**
 * The payload for a new line.
 * @param {object} parts
 * @param {string} parts.senderKey The conversation key that will relay it.
 * @param {string} [parts.body]
 * @param {string|null} [parts.gif]
 * @param {object|null} [parts.file] `{key, iv, kind, name, mime, size, width, height, durationMs, waveform}`
 * @param {object|null} [parts.replyTo] The line being answered, as the dock holds it.
 * @param {string} parts.me The writer's wallet.
 */
export const buildPayload = ({ senderKey, body = '', gif = null, file = null, replyTo = null, me }) => ({
  v: PAYLOAD_VERSION,
  senderKey,
  body,
  gif,
  file,
  replyTo: replyTo
    ? {
        id: replyTo.id,
        from: String(replyTo.sender).toLowerCase() === String(me).toLowerCase() ? 'self' : 'peer',
        body: (replyTo.body || '').slice(0, QUOTE_MAX_CHARS),
        gif: replyTo.gif ?? null,
        file: replyTo.file ? { name: replyTo.file.name, image: Boolean(replyTo.file.image || replyTo.file.kind === 'image'), voice: Boolean(replyTo.file.voice || replyTo.file.kind === 'voice') } : null,
      }
    : null,
})
