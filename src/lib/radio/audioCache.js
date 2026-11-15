/**
 * @file lib/radio/audioCache.js
 * @description Hup Radio's audio, served from Hup's own disk. A broadcast joins every track part
 * way through, so the browser needs any byte range of a file at once, and a public IPFS gateway
 * streams a cold file at about real time and can sit for many seconds on a range near its end
 * (where an MP4 keeps the index the browser must read first). Each track is fetched from IPFS
 * once, kept on disk, and served with ranges from there. Server-only.
 *
 * Settings, from .env:
 *   RADIO_AUDIO_CACHE_DIR  e.g. /srv/hupsocial/shared/radio-audio (default: the OS temp folder)
 */

import fs from 'fs'
import fsp from 'fs/promises'
import os from 'os'
import path from 'path'
import crypto from 'crypto'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import pool from '@/lib/db'
import { gatewayList } from '@/lib/ipfsGateways'
import { extractIPFSCid } from '@/lib/storageHelper'
import { RADIO_TRACK_MAX_BYTES } from '@/config/radio'

// A CID is a path segment of letters and digits; anything else never reaches the disk
const CID_RE = /^[A-Za-z0-9]{46,100}$/
// Per gateway: long enough for a cold 50 MB file over a slow peer
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000
// How long a "this CID is a radio track" answer is trusted before asking the database again
const KNOWN_TTL_MS = 5 * 60 * 1000

const cacheDir = () => process.env.RADIO_AUDIO_CACHE_DIR || path.join(os.tmpdir(), 'hup-radio-audio')
const fileFor = (cid) => path.join(cacheDir(), cid)

/** The bare CID of a stored track URI, or null when it is not an IPFS file this cache can hold. */
export const radioAudioCid = (uri) => {
  const cid = extractIPFSCid(uri)
  return cid && CID_RE.test(cid) ? cid : null
}

/** Where the browser plays a track from: this server for IPFS files, the stored URL otherwise. */
export const radioAudioPath = (cid) => `/api/v1/radio/audio/${cid}`

// --- Allow list ---

const known = new Map()

/** Only files that are some station's track are fetched and served: never an open IPFS proxy. */
const isRadioTrack = async (cid) => {
  const cached = known.get(cid)
  if (cached && Date.now() - cached.at < KNOWN_TTL_MS) return cached.ok
  const [[row]] = await pool.query('SELECT 1 AS ok FROM radio_tracks WHERE uri IN (?, ?) LIMIT 1', [`ipfs://${cid}`, cid])
  const ok = Boolean(row)
  known.set(cid, { ok, at: Date.now() })
  return ok
}

// --- Download ---

// One download per CID, however many listeners ask while it runs
const downloads = new Map()

const download = async (cid) => {
  await fsp.mkdir(cacheDir(), { recursive: true })
  const partial = path.join(cacheDir(), `.${cid}.${crypto.randomUUID()}.part`)
  let lastError = null

  for (const gateway of gatewayList()) {
    try {
      const response = await fetch(`${gateway}${cid}`, { redirect: 'follow', signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
      if (!response.ok || !response.body) throw new Error(`status ${response.status}`)
      const declared = Number(response.headers.get('content-length'))
      if (declared > RADIO_TRACK_MAX_BYTES) throw new Error('larger than a radio track may be')

      let received = 0
      const counted = Readable.fromWeb(response.body)
      counted.on('data', (chunk) => {
        received += chunk.length
        if (received > RADIO_TRACK_MAX_BYTES) counted.destroy(new Error('larger than a radio track may be'))
      })
      await pipeline(counted, fs.createWriteStream(partial))
      if (!received) throw new Error('empty file')
      await fsp.rename(partial, fileFor(cid))
      return fileFor(cid)
    } catch (error) {
      lastError = error
      await fsp.rm(partial, { force: true })
    }
  }
  throw new Error(`Could not fetch ${cid}: ${lastError?.message ?? 'no gateway answered'}`)
}

/**
 * The local copy of a track, fetching it first when it is not on disk yet.
 * @param {string} cid
 * @returns {Promise<string>} the file's path
 */
export const ensureRadioAudio = async (cid) => {
  const file = fileFor(cid)
  if (fs.existsSync(file)) return file
  if (!downloads.has(cid)) {
    downloads.set(
      cid,
      download(cid).finally(() => downloads.delete(cid)),
    )
  }
  return downloads.get(cid)
}

/**
 * Fetches a station's tracks onto disk in the background, one at a time and in play order, so
 * the next track is ready before the broadcast reaches it. Failures are logged and retried the
 * next time anyone tunes in.
 * @param {string[]} uris stored track URIs
 */
export const warmRadioAudio = (uris) => {
  const missing = uris.map(radioAudioCid).filter((cid) => cid && !fs.existsSync(fileFor(cid)) && !downloads.has(cid))
  if (!missing.length) return
  ;(async () => {
    for (const cid of missing) {
      await ensureRadioAudio(cid).catch((error) => console.warn('[RADIO_AUDIO_WARM]:', error.message))
    }
  })()
}

// --- Serving ---

// What the browser should decode, read from the file itself since IPFS keeps no type
const sniffType = async (file) => {
  const handle = await fsp.open(file, 'r')
  try {
    const { buffer } = await handle.read(Buffer.alloc(12), 0, 12, 0)
    if (buffer.toString('latin1', 4, 8) === 'ftyp') return 'audio/mp4'
    if (buffer.toString('latin1', 0, 4) === 'OggS') return 'audio/ogg'
    if (buffer.toString('latin1', 0, 4) === 'fLaC') return 'audio/flac'
    if (buffer.toString('latin1', 0, 4) === 'RIFF') return 'audio/wav'
    if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) return 'audio/webm'
    if (buffer[0] === 0xff && (buffer[1] & 0xf6) === 0xf0) return 'audio/aac'
    return 'audio/mpeg'
  } finally {
    await handle.close()
  }
}

/**
 * Answers a browser's request for a track, whole or by range, from the local copy.
 * @param {string} cid
 * @param {Request} request
 * @returns {Promise<Response>}
 */
export async function serveRadioAudio(cid, request) {
  if (!CID_RE.test(cid) || !(await isRadioTrack(cid))) return new Response('Not found', { status: 404 })

  const file = await ensureRadioAudio(cid)
  const { size } = await fsp.stat(file)
  const headers = {
    'Content-Type': await sniffType(file),
    'Accept-Ranges': 'bytes',
    // The bytes behind a CID never change
    'Cache-Control': 'public, max-age=31536000, immutable',
  }

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '')
  let start = 0
  let end = size - 1
  let status = 200
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1])
      end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
    } else {
      // "bytes=-N": the last N bytes
      start = Math.max(0, size - Number(range[2]))
    }
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
    }
    status = 206
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`
  }
  headers['Content-Length'] = String(end - start + 1)

  if (request.method === 'HEAD') return new Response(null, { status, headers })
  const body = Readable.toWeb(fs.createReadStream(file, { start, end }))
  return new Response(body, { status, headers })
}
