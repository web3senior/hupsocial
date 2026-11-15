/**
 * @file lib/radio/server.js
 * @description Hup Radio without a contract. Server-only.
 *
 * A frequency is bought for a year the same way the decoration shop sells: a quote fixes the
 * flat USD price in one network's coin, the buyer sends it to the treasury in an ordinary
 * transfer (from a wallet or a Universal Profile), and confirming checks that transfer onchain
 * (lib/onchainPayment.js) before granting or extending the year. Tips go straight from the
 * listener to the station owner and are recorded here, after the same check, for the tips list.
 */

import { randomBytes } from 'node:crypto'
import { ethers } from 'ethers'
import pool from '@/lib/db'
import { isEvmAddress, normalizeAddress, sameAddress } from '@/lib/address'
import { blockTime, coinPrice, isTxHash, paymentChain, readPayment } from '@/lib/onchainPayment'
import { deleteStorageAsset } from '@/lib/postStorageServer'
import { resolveStorageImageUrl, resolveStorageUrl } from '@/lib/storageHelper'
import { appChains } from '@/config/contracts'
import {
  RADIO_DESCRIPTION_MAX,
  RADIO_NAME_MAX,
  RADIO_PRICE_USD,
  RADIO_QUOTE_TTL_SECONDS,
  RADIO_STATION_MAX_BYTES,
  RADIO_STATION_MAX_TRACKS,
  RADIO_TERM_SECONDS,
  RADIO_TIP_MAX_AGE_SECONDS,
  RADIO_TIP_MESSAGE_MAX,
  RADIO_TRACK_MAX_BYTES,
  RADIO_TRACK_TITLE_MAX,
} from '@/config/radio'
import { freqLabel, parseFreq, stationStatus } from '@/lib/radio/shared'
import { ensureRadioTables } from '@/lib/radio/schema'
import { radioAudioCid, radioAudioPath, warmRadioAudio } from '@/lib/radio/audioCache'

// --- Storage ---

// Quotes are rounded up to a millionth of a coin, fine enough for a $25 price on any chain
const MICRO_COIN = 10n ** 12n
// Block times and this server's clock drift apart by seconds; a real payment is never refused for it
const CLOCK_SKEW_SECONDS = 60
const ORDER_ID_RE = /^[a-f0-9]{32}$/
// What the browser's upload hands back (lib/ipfs.js uploadFileToIPFS, the drops page's path)
const IPFS_URI_RE = /^ipfs:\/\/[A-Za-z0-9]{20,100}$/
// Artwork is drawn at most a few hundred pixels wide, so it goes through the resizing image proxy
const ARTWORK_WIDTH = 320
const TIPS_LIST_LIMIT = 30

export class RadioError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

const now = () => Math.floor(Date.now() / 1000)

const db = async () => {
  await ensureRadioTables()
  return pool
}

/** The address frequency payments go to, or an error saying radio is not set up here. */
const treasury = () => {
  const address = normalizeAddress(process.env.RADIO_TREASURY_ADDRESS || process.env.DECORATIONS_TREASURY_ADDRESS || '')
  if (!isEvmAddress(address)) throw new RadioError('Hup Radio is not set up on this deployment', 503)
  return address
}

export const requireFreq = (value) => {
  const freq = parseFreq(value)
  if (freq === null) throw new RadioError('That frequency is not on the dial')
  return freq
}

const cleanText = (value, max) =>
  String(value ?? '')
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max)

// --- Shapes ---

const toStation = (row, at = now()) => {
  const station = {
    freq: Number(row.freq),
    label: freqLabel(row.freq),
    owner: row.owner,
    name: row.name || '',
    description: row.description || '',
    logoUrl: row.logo_uri ? resolveStorageImageUrl(row.logo_uri, { width: ARTWORK_WIDTH }) : null,
    expiresAt: Number(row.expires_at),
    ownerOnAir: Boolean(row.on_air),
    takenDown: Boolean(row.taken_down),
    epochMs: Number(row.epoch_ms),
    trackCount: Number(row.track_count ?? 0),
    totalDurationMs: Number(row.total_duration_ms ?? 0),
  }
  station.status = stationStatus(station, at)
  // Plays only while paid up, switched on by its owner, not taken down, and with something to play
  station.onAir = station.status === 'active' && station.ownerOnAir && !station.takenDown && station.trackCount > 0
  return station
}

const toTrack = (row) => ({
  id: Number(row.id),
  title: row.title,
  durationMs: Number(row.duration_ms),
  sizeBytes: Number(row.size_bytes),
  // IPFS audio plays from Hup's disk copy, which answers any range at once (lib/radio/audioCache.js)
  url: radioAudioCid(row.uri) ? radioAudioPath(radioAudioCid(row.uri)) : resolveStorageUrl(row.uri),
  coverUrl: row.cover_uri ? resolveStorageImageUrl(row.cover_uri, { width: ARTWORK_WIDTH }) : null,
})

const toTip = (row) => {
  const chain = appChains.find((item) => item.id === Number(row.network_id))
  const decimals = chain?.nativeCurrency?.decimals ?? 18
  return {
    id: Number(row.id),
    tipper: row.tipper,
    networkId: Number(row.network_id),
    symbol: chain?.nativeCurrency?.symbol ?? '',
    amount: ethers.formatUnits(row.amount_wei, decimals),
    usdValue: row.usd_value === null ? null : Number(row.usd_value),
    message: row.message || '',
    txHash: row.tx_hash,
    createdAt: Math.floor(new Date(row.created_at).getTime() / 1000),
  }
}

const STATION_SELECT = `SELECT s.*,
    (SELECT COUNT(*) FROM radio_tracks t WHERE t.freq = s.freq AND t.owner = s.owner) AS track_count,
    (SELECT COALESCE(SUM(t.duration_ms), 0) FROM radio_tracks t WHERE t.freq = s.freq AND t.owner = s.owner) AS total_duration_ms
  FROM radio_stations s`

// --- Reads ---

/** Every frequency someone holds (paid up or in grace), for the dial. Free ones are simply absent. */
export async function readDial() {
  const conn = await db()
  const at = now()
  const [rows] = await conn.query(`${STATION_SELECT} ORDER BY s.freq`)
  const stations = rows.map((row) => toStation(row, at)).filter((station) => station.status !== 'free')
  return {
    stations,
    priceUsd: RADIO_PRICE_USD,
    termSeconds: RADIO_TERM_SECONDS,
    serverNowMs: Date.now(),
  }
}

/** One frequency: its station (or null when free), playlist and latest tips. */
export async function readStation(value) {
  const freq = requireFreq(value)
  const conn = await db()
  const [[row]] = await conn.query(`${STATION_SELECT} WHERE s.freq = ?`, [freq])
  const station = row ? toStation(row) : null
  const held = station && station.status !== 'free'

  const [tracks] = held
    ? await conn.query('SELECT * FROM radio_tracks WHERE freq = ? AND owner = ? ORDER BY position, id', [freq, station.owner])
    : [[]]
  const tips = held ? await readTips(freq) : []
  // Someone is tuning in: have every track on disk before the broadcast reaches it
  if (held && !station.takenDown) warmRadioAudio(tracks.map((track) => track.uri))

  return {
    freq,
    label: freqLabel(freq),
    station: held ? station : null,
    tracks: held && !station.takenDown ? tracks.map(toTrack) : [],
    tips,
    priceUsd: RADIO_PRICE_USD,
    serverNowMs: Date.now(),
  }
}

/** The latest tips a frequency received while its current owner holds it. */
export async function readTips(freq) {
  const conn = await db()
  const [[station]] = await conn.query('SELECT owner FROM radio_stations WHERE freq = ?', [freq])
  if (!station) return []
  const [rows] = await conn.query(
    'SELECT * FROM radio_tips WHERE freq = ? AND recipient = ? ORDER BY created_at DESC, id DESC LIMIT ?',
    [freq, station.owner, TIPS_LIST_LIMIT],
  )
  return rows.map(toTip)
}

/** The frequencies a wallet holds, paid up or in grace. */
export async function readOwnedStations(address) {
  const owner = normalizeAddress(address)
  if (!isEvmAddress(owner)) return []
  const conn = await db()
  const at = now()
  const [rows] = await conn.query(`${STATION_SELECT} WHERE s.owner = ? ORDER BY s.freq`, [owner])
  return rows.map((row) => toStation(row, at)).filter((station) => station.status !== 'free')
}

// --- Buying ---

/**
 * Prices a year of one frequency in one network's coin and holds it for the buyer while they pay.
 * A free frequency goes to whoever pays first; a held one can only be renewed by its owner.
 * @param {{buyer: string, freq: number|string, chainId: number}} body
 */
export async function quoteFrequency(body) {
  const to = treasury()
  const buyer = normalizeAddress(body?.buyer)
  if (!isEvmAddress(buyer)) throw new RadioError('Connect a wallet to buy a frequency')
  const freq = requireFreq(body?.freq)
  const conn = await db()
  const at = now()

  const [[row]] = await conn.query('SELECT owner, expires_at FROM radio_stations WHERE freq = ?', [freq])
  const station = row ? { owner: row.owner, expiresAt: Number(row.expires_at) } : null
  const status = stationStatus(station, at)
  const renewal = status !== 'free' && sameAddress(station.owner, buyer)
  if (status !== 'free' && !renewal) {
    throw new RadioError(status === 'grace' ? `${freqLabel(freq)} FM is held for its owner to renew` : `${freqLabel(freq)} FM is already taken`, 409)
  }

  if (!renewal) {
    const [[pending]] = await conn.query(
      "SELECT id FROM radio_orders WHERE freq = ? AND status = 'open' AND buyer <> ? AND expires_at > ? LIMIT 1",
      [freq, buyer, at],
    )
    if (pending) throw new RadioError('Someone is checking out this frequency right now, try again in a few minutes', 409)
  }

  const chain = paymentChain(body?.chainId)
  const usdPrice = await coinPrice(chain)
  const microCoins = BigInt(Math.ceil((RADIO_PRICE_USD / usdPrice) * 1e6))
  const amountWei = microCoins * MICRO_COIN

  const id = randomBytes(16).toString('hex')
  const expiresAt = at + RADIO_QUOTE_TTL_SECONDS
  await conn.query(
    `INSERT INTO radio_orders (id, buyer, freq, network_id, amount_wei, price_usd, coin_usd_price, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, buyer, freq, chain.id, amountWei.toString(), RADIO_PRICE_USD, usdPrice, at, expiresAt],
  )

  return {
    orderId: id,
    to,
    freq,
    renewal,
    chainId: chain.id,
    amountWei: amountWei.toString(),
    symbol: chain.nativeCurrency.symbol,
    priceUsd: RADIO_PRICE_USD,
    expiresAt,
  }
}

/**
 * Gives a frequency to `owner` until `expiresAt`, inside the caller's transaction. A new owner
 * starts with a clean station: the previous owner's tracks are deleted and their files are
 * returned for the caller to release once the transaction commits. The same owner getting it back
 * keeps their station as it was.
 * @param {object|null} row The station row, read FOR UPDATE, or null when never held.
 * @returns {Promise<string[]>} Storage URIs to release after commit.
 */
const assignStation = async (connection, row, freq, owner, expiresAt, at) => {
  const keepSettings = row && sameAddress(row.owner, owner)
  let released = []
  if (row && !keepSettings) {
    const [old] = await connection.query('SELECT uri, cover_uri FROM radio_tracks WHERE freq = ?', [freq])
    released = old.flatMap((track) => [track.uri, track.cover_uri]).filter(Boolean)
    if (row.logo_uri) released.push(row.logo_uri)
    await connection.query('DELETE FROM radio_tracks WHERE freq = ?', [freq])
  }
  await connection.query(
    `INSERT INTO radio_stations (freq, owner, name, description, expires_at, on_air, taken_down, epoch_ms, acquired_at)
      VALUES (?, ?, '', '', ?, 1, 0, ?, ?)
      ON DUPLICATE KEY UPDATE owner = VALUES(owner), expires_at = VALUES(expires_at), on_air = 1, taken_down = 0,
        epoch_ms = VALUES(epoch_ms), acquired_at = VALUES(acquired_at)
        ${keepSettings ? '' : ", name = '', description = '', logo_uri = NULL"}`,
    [freq, owner, expiresAt, Date.now(), at],
  )
  return released
}

const refundError = (freq) =>
  new RadioError(`${freqLabel(freq)} FM was taken before your payment arrived. Hup will refund it — contact support with this transaction.`, 409)

/**
 * Checks the transfer that pays an order, then grants the frequency or extends its year. Safe to
 * repeat for the same order and transfer. The quote's expiry is not enforced: by now the money
 * has moved, and honouring a few minutes of price drift beats refusing a real payment.
 * @param {{orderId: string, txHash: string}} body
 */
export async function confirmFrequencyOrder(body) {
  const to = treasury()
  if (!ORDER_ID_RE.test(String(body?.orderId)) || !isTxHash(body?.txHash)) throw new RadioError('An order and its transaction are required')
  const txHash = body.txHash.toLowerCase()
  const conn = await db()

  const [[order]] = await conn.query('SELECT * FROM radio_orders WHERE id = ?', [body.orderId])
  if (!order) throw new RadioError('That order does not exist', 404)
  const freq = Number(order.freq)

  if (order.tx_hash) {
    if (order.tx_hash !== txHash) throw new RadioError('That order is already paid by another transfer', 409)
    if (order.status === 'refund') throw refundError(freq)
    return readStation(freq)
  }

  const chain = paymentChain(order.network_id)
  const { paid, blockNumber, provider } = await readPayment(chain, txHash, order.buyer, to)
  if (paid <= 0n) throw new RadioError('That transfer is not a payment from this wallet to Hup')
  if (paid < BigInt(order.amount_wei)) throw new RadioError('That transfer is less than the quoted price')
  if ((await blockTime(provider, blockNumber)) < Number(order.created_at) - CLOCK_SKEW_SECONDS) {
    throw new RadioError('That transfer was sent before this order was opened')
  }

  let replacedTracks = []
  let refunded = false
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const paidAt = now()
    const [marked] = await connection.query(
      "UPDATE radio_orders SET tx_hash = ?, paid_at = ?, status = 'paid' WHERE id = ? AND tx_hash IS NULL",
      [txHash, paidAt, order.id],
    )
    // Lost a race with a second confirm of the same order: whichever got there first decides
    if (!marked.affectedRows) {
      await connection.rollback()
      return confirmFrequencyOrder(body)
    }

    const [[row]] = await connection.query('SELECT * FROM radio_stations WHERE freq = ? FOR UPDATE', [freq])
    const station = row ? { owner: row.owner, expiresAt: Number(row.expires_at) } : null
    const status = stationStatus(station, paidAt)

    if (status !== 'free' && sameAddress(station.owner, order.buyer)) {
      // Renewal: another year on top of whatever is left
      const from = Math.max(station.expiresAt, paidAt)
      await connection.query('UPDATE radio_stations SET expires_at = ? WHERE freq = ?', [from + RADIO_TERM_SECONDS, freq])
    } else if (status === 'free') {
      replacedTracks = await assignStation(connection, row, freq, order.buyer, paidAt + RADIO_TERM_SECONDS, paidAt)
    } else {
      // Someone else's payment landed first; the money is real, so the order is kept for a refund
      await connection.query("UPDATE radio_orders SET status = 'refund' WHERE id = ?", [order.id])
      refunded = true
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    if (error?.code === 'ER_DUP_ENTRY') throw new RadioError('That transfer already paid for another order', 409)
    throw error
  } finally {
    connection.release()
  }

  if (refunded) {
    console.warn('[RADIO_REFUND_NEEDED]:', order.id, txHash)
    throw refundError(freq)
  }
  // Best effort: the previous owner's audio is unreachable either way once its rows are gone
  for (const uri of replacedTracks) await releaseUpload(uri)
  return readStation(freq)
}

// --- Managing ---

/** The station row, when `address` holds the frequency (paid up or renewing in grace). */
export const ownedStation = async (address, freq) => {
  const owner = normalizeAddress(address)
  if (!isEvmAddress(owner)) throw new RadioError('Sign in to manage your station', 401)
  const conn = await db()
  const [[row]] = await conn.query(`${STATION_SELECT} WHERE s.freq = ?`, [freq])
  const station = row ? toStation(row) : null
  if (!station || station.status === 'free' || !sameAddress(station.owner, owner)) {
    throw new RadioError(`You do not hold ${freqLabel(freq)} FM`, 403)
  }
  return station
}

/** Name, description, logo and the on-air switch. A logo of null removes it. */
export async function updateStation(address, value, body) {
  const freq = requireFreq(value)
  await ownedStation(address, freq)
  const fields = []
  const params = []
  let replacedLogo = null
  if (body?.logoUri !== undefined) {
    const logo = body.logoUri === null ? null : requireUpload(body.logoUri, 'logo')
    const [[current]] = await pool.query('SELECT logo_uri FROM radio_stations WHERE freq = ?', [freq])
    fields.push('logo_uri = ?')
    params.push(logo)
    if (current?.logo_uri && current.logo_uri !== logo) replacedLogo = current.logo_uri
  }
  if (body?.name !== undefined) {
    fields.push('name = ?')
    params.push(cleanText(body.name, RADIO_NAME_MAX))
  }
  if (body?.description !== undefined) {
    fields.push('description = ?')
    params.push(cleanText(body.description, RADIO_DESCRIPTION_MAX))
  }
  if (body?.onAir !== undefined) {
    fields.push('on_air = ?')
    params.push(body.onAir ? 1 : 0)
  }
  if (fields.length) await pool.query(`UPDATE radio_stations SET ${fields.join(', ')} WHERE freq = ?`, [...params, freq])
  if (replacedLogo) await releaseUpload(replacedLogo)
  return readStation(freq)
}

/** An uploaded file's IPFS URI, or an error when the client sent anything else. */
const requireUpload = (value, what) => {
  const uri = String(value || '').trim()
  if (!IPFS_URI_RE.test(uri)) throw new RadioError(`Upload the ${what} first`)
  return uri
}

/**
 * Deletes a file Hup Radio no longer uses. IPFS gives identical bytes the same URI, so two
 * stations can share one: the file is only unpinned once no station or track still points at it.
 */
const releaseUpload = async (uri) => {
  if (!uri) return
  const [[stillUsed]] = await pool.query(
    'SELECT (SELECT COUNT(*) FROM radio_tracks WHERE uri = ? OR cover_uri = ?) + (SELECT COUNT(*) FROM radio_stations WHERE logo_uri = ?) AS uses',
    [uri, uri, uri],
  )
  if (Number(stillUsed.uses) > 0) return
  await deleteStorageAsset(uri).catch((error) => console.warn('[RADIO_FILE_DELETE]:', error.message))
}

/**
 * Adds an uploaded file to the end of the playlist. The browser uploads it the way the drops page
 * does (lib/ipfs.js) and sends back its IPFS URI, size and duration. Size and duration are the
 * client's reading, bounded here; a wrong one only affects the owner's own station.
 */
export async function addTrack(address, value, body) {
  const freq = requireFreq(value)
  const station = await ownedStation(address, freq)
  if (body?.rightsConfirmed !== true) throw new RadioError('Confirm you have the rights to broadcast this audio')

  const uri = requireUpload(body?.uri, 'audio')
  const title = cleanText(body?.title, RADIO_TRACK_TITLE_MAX) || 'Untitled'
  const durationMs = Math.round(Number(body?.durationMs))
  if (!Number.isFinite(durationMs) || durationMs < 1000 || durationMs > 6 * 60 * 60 * 1000) {
    throw new RadioError('Could not read how long this audio is')
  }
  const size = Math.round(Number(body?.sizeBytes))
  if (!Number.isFinite(size) || size <= 0) throw new RadioError('The file size is missing')
  if (size > RADIO_TRACK_MAX_BYTES) throw new RadioError(`Each file can be up to ${RADIO_TRACK_MAX_BYTES / (1024 * 1024)} MB`, 413)
  if (station.trackCount >= RADIO_STATION_MAX_TRACKS) throw new RadioError(`A station can hold up to ${RADIO_STATION_MAX_TRACKS} tracks`, 413)

  const [[used]] = await pool.query('SELECT COALESCE(SUM(size_bytes), 0) AS bytes FROM radio_tracks WHERE freq = ? AND owner = ?', [freq, station.owner])
  if (Number(used.bytes) + size > RADIO_STATION_MAX_BYTES) {
    throw new RadioError(`This station is out of space (${RADIO_STATION_MAX_BYTES / (1024 * 1024)} MB in all)`, 413)
  }
  const [[existing]] = await pool.query('SELECT id FROM radio_tracks WHERE uri = ? AND freq = ? AND owner = ?', [uri, freq, station.owner])
  if (existing) throw new RadioError('That track is already on this station', 409)

  const [[last]] = await pool.query('SELECT COALESCE(MAX(position), 0) AS position FROM radio_tracks WHERE freq = ? AND owner = ?', [freq, station.owner])
  await pool.query(
    'INSERT INTO radio_tracks (freq, owner, uri, title, duration_ms, size_bytes, position) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [freq, station.owner, uri, title, durationMs, size, Number(last.position) + 1],
  )
  warmRadioAudio([uri])
  return readStation(freq)
}

/** Puts the playlist in the given order of track ids. Listeners pick it up at the next track. */
export async function reorderTracks(address, value, body) {
  const freq = requireFreq(value)
  const station = await ownedStation(address, freq)
  const ids = Array.isArray(body?.order) ? body.order.map(Number).filter(Number.isInteger) : []
  if (!ids.length) throw new RadioError('Send the tracks in their new order')
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    for (const [index, id] of ids.entries()) {
      await connection.query('UPDATE radio_tracks SET position = ? WHERE id = ? AND freq = ? AND owner = ?', [index + 1, id, freq, station.owner])
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
  return readStation(freq)
}

/** Sets or removes (null) one track's cover art; the replaced image is deleted. */
export async function updateTrack(address, value, trackId, body) {
  const freq = requireFreq(value)
  const station = await ownedStation(address, freq)
  const [[track]] = await pool.query('SELECT id, cover_uri FROM radio_tracks WHERE id = ? AND freq = ? AND owner = ?', [Number(trackId), freq, station.owner])
  if (!track) throw new RadioError('That track is not on this station', 404)
  if (body?.coverUri !== undefined) {
    const cover = body.coverUri === null ? null : requireUpload(body.coverUri, 'cover')
    await pool.query('UPDATE radio_tracks SET cover_uri = ? WHERE id = ?', [cover, track.id])
    if (track.cover_uri && track.cover_uri !== cover) await releaseUpload(track.cover_uri)
  }
  return readStation(freq)
}

/** Takes a track off the playlist and deletes its file. */
export async function deleteTrack(address, value, trackId) {
  const freq = requireFreq(value)
  const station = await ownedStation(address, freq)
  const [[track]] = await pool.query('SELECT id, uri, cover_uri FROM radio_tracks WHERE id = ? AND freq = ? AND owner = ?', [Number(trackId), freq, station.owner])
  if (!track) throw new RadioError('That track is not on this station', 404)
  await pool.query('DELETE FROM radio_tracks WHERE id = ?', [track.id])
  await releaseUpload(track.uri)
  await releaseUpload(track.cover_uri)
  return readStation(freq)
}

// --- Tips ---

/**
 * Records a tip a listener already sent to the station owner. The transfer is checked onchain:
 * from the tipper, to the current owner, recent, and never recorded before.
 * @param {{freq: number, tipper: string, chainId: number, txHash: string, message?: string}} body
 */
export async function recordTip(body) {
  const freq = requireFreq(body?.freq)
  const tipper = normalizeAddress(body?.tipper)
  if (!isEvmAddress(tipper)) throw new RadioError('A tipper wallet is required')
  if (!isTxHash(body?.txHash)) throw new RadioError('Invalid transaction')
  const txHash = body.txHash.toLowerCase()
  const conn = await db()

  const [[row]] = await conn.query('SELECT owner, expires_at FROM radio_stations WHERE freq = ?', [freq])
  const station = row ? { owner: row.owner, expiresAt: Number(row.expires_at) } : null
  if (stationStatus(station, now()) === 'free') throw new RadioError(`${freqLabel(freq)} FM has no owner to tip`, 404)
  if (sameAddress(station.owner, tipper)) throw new RadioError('You cannot tip your own station')

  const chain = paymentChain(body?.chainId)
  const { paid, blockNumber, provider } = await readPayment(chain, txHash, tipper, station.owner)
  if (paid <= 0n) throw new RadioError('That transfer is not a tip from this wallet to the station owner')
  if ((await blockTime(provider, blockNumber)) < now() - RADIO_TIP_MAX_AGE_SECONDS) throw new RadioError('That transfer is too old to count as a tip')

  const usdPrice = await coinPrice(chain).catch(() => null)
  const decimals = chain.nativeCurrency.decimals ?? 18
  const usdValue = usdPrice ? Number(ethers.formatUnits(paid, decimals)) * usdPrice : null

  try {
    await conn.query(
      'INSERT INTO radio_tips (freq, recipient, tipper, network_id, tx_hash, amount_wei, usd_value, message) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [freq, station.owner, tipper, chain.id, txHash, paid.toString(), usdValue === null ? null : usdValue.toFixed(2), cleanText(body?.message, RADIO_TIP_MESSAGE_MAX)],
    )
  } catch (error) {
    // Recording the same tip twice is a retry, not a second tip
    if (error?.code !== 'ER_DUP_ENTRY') throw error
  }
  return readTips(freq)
}

// --- Admin ---

const ADMIN_MAX_YEARS = 10
const ADMIN_ORDERS_LIMIT = 100

const toOrder = (row) => {
  const chain = appChains.find((item) => item.id === Number(row.network_id))
  return {
    id: row.id,
    buyer: row.buyer,
    freq: Number(row.freq),
    label: freqLabel(row.freq),
    networkId: Number(row.network_id),
    network: chain?.name ?? String(row.network_id),
    symbol: chain?.nativeCurrency?.symbol ?? '',
    amount: ethers.formatUnits(row.amount_wei, chain?.nativeCurrency?.decimals ?? 18),
    priceUsd: Number(row.price_usd),
    status: row.status,
    txHash: row.tx_hash,
    createdAt: Number(row.created_at),
    paidAt: row.paid_at === null ? null : Number(row.paid_at),
  }
}

/** Everything the admin page shows: every station row (lapsed ones too), the latest orders, totals. */
export async function readRadioAdmin() {
  const conn = await db()
  const at = now()
  const [stations] = await conn.query(`${STATION_SELECT} ORDER BY s.freq`)
  // Every station's playlist, taken-down ones included, so the admin can hear what is on each
  const [trackRows] = await conn.query(
    'SELECT t.* FROM radio_tracks t JOIN radio_stations s ON s.freq = t.freq AND s.owner = t.owner ORDER BY t.freq, t.position, t.id',
  )
  const tracksByFreq = new Map()
  for (const row of trackRows) {
    const list = tracksByFreq.get(Number(row.freq)) ?? []
    list.push({ ...toTrack(row), addedAt: Math.floor(new Date(row.created_at).getTime() / 1000) })
    tracksByFreq.set(Number(row.freq), list)
  }
  const [orders] = await conn.query('SELECT * FROM radio_orders ORDER BY created_at DESC LIMIT ?', [ADMIN_ORDERS_LIMIT])
  const [[totals]] = await conn.query(
    "SELECT COUNT(*) AS paid, COALESCE(SUM(price_usd), 0) AS revenue, SUM(status = 'refund') AS refunds FROM radio_orders WHERE status IN ('paid', 'refund')",
  )
  return {
    stations: stations.map((row) => ({ ...toStation(row, at), tracks: tracksByFreq.get(Number(row.freq)) ?? [] })),
    orders: orders.map(toOrder),
    totals: { paidOrders: Number(totals.paid), revenueUsd: Number(totals.revenue), refundsDue: Number(totals.refunds ?? 0) },
    priceUsd: RADIO_PRICE_USD,
  }
}

/**
 * Applies one signed admin action. The caller has already checked the admin wallet's signature.
 * - `grant`: gives `freq` to `owner` for `years`; the same owner's time is extended instead.
 * - `extend`: adds `days` to a held frequency.
 * - `takedown`: silences (true) or restores (false) a station without touching ownership.
 * - `revoke`: frees the frequency and deletes its station and files.
 * - `confirm`: settles an order from its transaction, through the same onchain check as checkout.
 */
export async function applyRadioAdminAction(body) {
  const action = String(body?.action || '')

  if (action === 'confirm') return confirmFrequencyOrder({ orderId: body?.orderId, txHash: body?.txHash })

  const freq = requireFreq(body?.freq)
  const conn = await db()
  const at = now()

  if (action === 'grant') {
    const owner = normalizeAddress(body?.owner)
    if (!isEvmAddress(owner)) throw new RadioError('A valid wallet address is required')
    const years = Number(body?.years)
    if (!Number.isInteger(years) || years < 1 || years > ADMIN_MAX_YEARS) throw new RadioError(`Years must be 1 to ${ADMIN_MAX_YEARS}`)

    let released = []
    const connection = await pool.getConnection()
    try {
      await connection.beginTransaction()
      const [[row]] = await connection.query('SELECT * FROM radio_stations WHERE freq = ? FOR UPDATE', [freq])
      const station = row ? { owner: row.owner, expiresAt: Number(row.expires_at) } : null
      const sameHolder = stationStatus(station, at) !== 'free' && sameAddress(station.owner, owner)
      const from = sameHolder ? Math.max(station.expiresAt, at) : at
      released = await assignStation(connection, row, freq, owner, from + years * RADIO_TERM_SECONDS, at)
      await connection.commit()
    } catch (error) {
      await connection.rollback().catch(() => {})
      throw error
    } finally {
      connection.release()
    }
    for (const uri of released) await releaseUpload(uri)
    return readStation(freq)
  }

  const [[row]] = await conn.query('SELECT * FROM radio_stations WHERE freq = ?', [freq])
  if (!row) throw new RadioError(`${freqLabel(freq)} FM has no station`, 404)

  if (action === 'extend') {
    const days = Number(body?.days)
    if (!Number.isInteger(days) || days < 1 || days > ADMIN_MAX_YEARS * 366) throw new RadioError('Days must be a whole number of days')
    const from = Math.max(Number(row.expires_at), at)
    await conn.query('UPDATE radio_stations SET expires_at = ? WHERE freq = ?', [from + days * 86_400, freq])
    return readStation(freq)
  }

  if (action === 'takedown') {
    await conn.query('UPDATE radio_stations SET taken_down = ? WHERE freq = ?', [body?.takenDown ? 1 : 0, freq])
    return readStation(freq)
  }

  if (action === 'revoke') {
    const [tracks] = await conn.query('SELECT uri, cover_uri FROM radio_tracks WHERE freq = ?', [freq])
    await conn.query('DELETE FROM radio_tracks WHERE freq = ?', [freq])
    await conn.query('DELETE FROM radio_stations WHERE freq = ?', [freq])
    for (const uri of [...tracks.flatMap((track) => [track.uri, track.cover_uri]), row.logo_uri]) await releaseUpload(uri)
    return readStation(freq)
  }

  throw new RadioError('Unknown action')
}
