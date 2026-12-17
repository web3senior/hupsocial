/**
 * @file lib/islandTv.js
 * @description Island TVs, server side (config/islandTv.js). An island's owner buys a TV for it
 * (lib/islandShop.js sells it as order kind 'tv'), fills its playlist with YouTube links and plays,
 * pauses or skips; everyone watching sees the same video at the same second, worked out from where
 * the playlist was set going and when (tvNow). The TV belongs to the island, so it stays when the
 * island changes hands. Server-only.
 *
 * While a gated event (lib/islandEvents.js) is on the island, only those who can come to it watch.
 * Visitors can report a video; the admin can switch any TV off (lib/islandTv's setTvSwitchedOff).
 */

import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { findPlot } from '@/config/islandPlots'
import { TV_PLAYLIST_MAX, TV_PRICE_USD, tvNow, youtubeId } from '@/config/islandTv'
import { canAttend, liveEventOn } from '@/lib/islandEvents'
import { LayoutError } from '@/lib/islandLayout'

const now = () => Math.floor(Date.now() / 1000)
const TITLE_MAX = 200
const LOOKUP_TIMEOUT_MS = 6000
// The longest video a TV plays through by itself (12 hours); anything longer holds until skipped
const LENGTH_MAX = 12 * 3600

/** The TV tables missing: a clear 503 naming the migration instead of a crash. */
export const tvTablesMissing = (error) => {
  if (error?.code !== 'ER_NO_SUCH_TABLE' && !/Data truncated for column 'kind'/.test(error?.message ?? '')) return null
  console.warn('[ISLAND_TV_MISSING]: apply deploy/migrations/20261218-island-events-tv.sql')
  return new LayoutError('Island TVs are not set up on this deployment yet', 503)
}

const parseList = (value) => {
  const list = typeof value === 'string' ? JSON.parse(value) : value
  return Array.isArray(list) ? list : []
}

const fromRow = (row) => ({
  playlist: parseList(row.playlist),
  idx: Number(row.idx),
  startedMs: Number(row.started_ms),
  pausedAt: row.paused_at == null ? null : Number(row.paused_at),
  off: Boolean(row.switched_off),
})

async function readRow(db, plotId) {
  const [[row]] = await db.execute('SELECT * FROM island_tvs WHERE plot_id = ?', [plotId]).catch((error) => {
    throw tvTablesMissing(error) ?? error
  })
  return row ?? null
}

async function ownerOf(db, plotId) {
  const [[held]] = await db.execute('SELECT owner_address FROM island_plots WHERE plot_id = ?', [plotId])
  return held?.owner_address ?? null
}

// --- Buying ---

/** Prices a TV for one of the buyer's islands that doesn't have one: items are [island]. */
export async function quoteTv(db, buyer, items) {
  const plot = findPlot(Array.isArray(items) ? items[0] : null)
  if (!plot) throw new LayoutError('Choose one of your islands for the TV')
  if ((await ownerOf(db, plot.id)) !== buyer) throw new LayoutError('Only the island’s owner can buy it a TV', 403)
  if (await readRow(db, plot.id)) throw new LayoutError('This island already has a TV', 409)
  return { priceUsd: TV_PRICE_USD, items: [String(plot.id)] }
}

/** A paid TV order: the island has a TV from now on, with an empty playlist. */
export async function grantTv(connection, order, paidAt) {
  const plotId = Number(String(order.items).split(',')[0])
  await connection.execute(
    "INSERT IGNORE INTO island_tvs (plot_id, order_id, playlist, idx, started_ms, paused_at, bought_at, updated_at) VALUES (?, ?, '[]', 0, 0, NULL, ?, ?)",
    [plotId, order.id, paidAt, paidAt],
  )
}

// --- Reads ---

/**
 * What every TV on the island shows, for the world: by island, `{ video, title, playing }` (video
 * null for an empty or switched-off TV). Nothing before the TVs' migration.
 * @returns {Promise<Map<number, { video: string|null, title: string|null, playing: boolean }>>}
 */
export async function readTvScreens(db) {
  const [rows] = await db.execute('SELECT plot_id, playlist, idx, started_ms, paused_at, switched_off FROM island_tvs').catch((error) => {
    if (error?.code === 'ER_NO_SUCH_TABLE') return [[]]
    throw error
  })
  const at = Date.now()
  return new Map(
    rows.map((row) => {
      const tv = fromRow(row)
      const playing = tv.off ? null : tvNow(tv, at)
      return [Number(row.plot_id), { video: playing?.video.id ?? null, title: playing?.video.title ?? null, playing: Boolean(playing?.playing) }]
    }),
  )
}

/**
 * One island's TV for a viewer: whether it has one (and its price when not), the playlist, and
 * what's on now (`now`: index, video, offset in seconds, playing). Its owner gets the playlist even
 * when an admin has switched it off. While a gated event is on there, someone who can't come gets
 * `locked` with the event instead.
 * @param {string|null} viewer the signed-in wallet, if any
 */
export async function readTv(db, plotId, viewer) {
  const plot = findPlot(plotId)
  if (!plot) throw new LayoutError('That island does not exist', 404)
  const [owner, row] = await Promise.all([ownerOf(db, plot.id), readRow(db, plot.id)])
  const who = normalizeAddress(viewer)
  const mine = Boolean(owner) && isEvmAddress(who) && owner === who
  if (!row) return { plot: plot.id, owned: false, mine, priceUsd: TV_PRICE_USD }
  const tv = fromRow(row)
  const base = { plot: plot.id, owned: true, mine, off: tv.off, serverMs: Date.now() }
  if (tv.off) return { ...base, playlist: mine ? tv.playlist : [], now: null }
  const live = await liveEventOn(db, plot.id)
  const event = live ? { id: live.id, title: live.title, access: live.access, gate: live.gate } : null
  if (live && live.access !== 'open' && !mine && !(await canAttend(db, live, who))) {
    return { ...base, event, locked: true, playlist: [], now: null }
  }
  return { ...base, event, playlist: tv.playlist, now: tvNow(tv, base.serverMs) }
}

// --- Looking videos up ---

/**
 * A YouTube video's title, through YouTube's public oEmbed: which also says whether the video
 * exists and lets other sites play it.
 */
async function lookUpVideo(id) {
  const url = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`
  let response
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS), cache: 'no-store' })
  } catch {
    throw new LayoutError('Could not reach YouTube to check that video, try again shortly', 503)
  }
  if (response.status === 401 || response.status === 403) throw new LayoutError('That video can only be watched on YouTube itself')
  if (!response.ok) throw new LayoutError('That video wasn’t found on YouTube')
  const data = await response.json().catch(() => null)
  return String(data?.title || 'YouTube video').slice(0, TITLE_MAX)
}

/**
 * A video's length in seconds from its YouTube page, or null when it can't be read: a best effort,
 * so the playlist can move on by itself. An owner's player fills in any it misses.
 */
async function lookUpLength(id) {
  try {
    const response = await fetch(`https://www.youtube.com/watch?v=${id}`, {
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
      headers: { 'Accept-Language': 'en' },
      cache: 'no-store',
    })
    if (!response.ok) return null
    const seconds = Number((await response.text()).match(/"lengthSeconds":"(\d+)"/)?.[1])
    return seconds > 0 && seconds <= LENGTH_MAX ? seconds : null
  } catch {
    return null
  }
}

// --- The owner's remote ---

/**
 * The TV set going from `index`, `offset` seconds in: playing now, or held there when `paused`.
 * Every change goes through here, so viewers always work from one starting point.
 */
const anchor = (tv, index, offset = 0, paused = false) => ({
  ...tv,
  idx: tv.playlist.length ? ((index % tv.playlist.length) + tv.playlist.length) % tv.playlist.length : 0,
  startedMs: Date.now() - Math.round(offset * 1000),
  pausedAt: paused ? Math.floor(offset) : null,
})

/**
 * Works an island's TV for its owner.
 * @param {Object} body `{ plot, action, ...}`: `add` `{ url }` puts a video on the end (and starts an
 *   empty TV); `remove` `{ index }`; `play` `{ index }` plays one from the start; `pause`; `resume`;
 *   `next`; `prev`; `length` `{ index, video, seconds }` fills in a length a player read. YouTube
 *   won't always tell the server a video's length, so any signed-in viewer's player may fill in one
 *   that isn't known yet (the playlist can't move on without it); only the owner's can change one.
 */
export async function controlTv(db, wallet, body) {
  const who = normalizeAddress(wallet)
  const plot = findPlot(body?.plot)
  if (!plot) throw new LayoutError('That island does not exist', 404)
  const isOwner = (await ownerOf(db, plot.id)) === who
  if (!isOwner && body?.action !== 'length') throw new LayoutError('Only the island’s owner can work its TV', 403)
  const row = await readRow(db, plot.id)
  if (!row) throw new LayoutError('This island has no TV yet', 404)
  let tv = fromRow(row)
  const current = tvNow(tv, Date.now())
  const count = tv.playlist.length
  const at = (value) => {
    const index = Math.floor(Number(value))
    if (!(index >= 0 && index < count)) throw new LayoutError('That video isn’t on the playlist')
    return index
  }

  switch (body?.action) {
    case 'add': {
      const id = youtubeId(body?.url)
      if (!id) throw new LayoutError('Paste a YouTube link')
      if (count >= TV_PLAYLIST_MAX) throw new LayoutError(`A playlist holds up to ${TV_PLAYLIST_MAX} videos`)
      if (tv.playlist.some((video) => video.id === id)) throw new LayoutError('That video is already on the playlist', 409)
      const [title, seconds] = await Promise.all([lookUpVideo(id), lookUpLength(id)])
      const playlist = [...tv.playlist, { id, title, seconds }]
      // The first video starts at once; otherwise what's on carries on where it is
      tv = count ? anchor({ ...tv, playlist }, current.index, current.offset, !current.playing) : anchor({ ...tv, playlist }, 0)
      break
    }
    case 'remove': {
      const index = at(body?.index)
      const playlist = tv.playlist.filter((_, i) => i !== index)
      if (!current || index === current.index) tv = anchor({ ...tv, playlist }, index, 0, Boolean(current && !current.playing))
      else tv = anchor({ ...tv, playlist }, index < current.index ? current.index - 1 : current.index, current.offset, !current.playing)
      break
    }
    case 'play':
      tv = anchor(tv, at(body?.index))
      break
    case 'pause':
      if (current?.playing) tv = anchor(tv, current.index, current.offset, true)
      break
    case 'resume':
      if (current && !current.playing) tv = anchor(tv, current.index, current.offset)
      break
    case 'next':
    case 'prev':
      if (current) tv = anchor(tv, current.index + (body.action === 'next' ? 1 : -1))
      break
    case 'length': {
      const index = at(body?.index)
      const seconds = Math.round(Number(body?.seconds))
      if (tv.playlist[index].id !== String(body?.video) || !(seconds > 0 && seconds <= LENGTH_MAX)) throw new LayoutError('That length doesn’t fit the video')
      const known = Number(tv.playlist[index].seconds) || 0
      if (known === seconds || (known && !isOwner)) return readTv(db, plot.id, who)
      const playlist = tv.playlist.map((video, i) => (i === index ? { ...video, seconds } : video))
      // What's on keeps its place: knowing a length only matters once that video ends
      tv = current ? anchor({ ...tv, playlist }, current.index, current.offset, !current.playing) : { ...tv, playlist }
      break
    }
    default:
      throw new LayoutError('Unknown TV action')
  }

  await db.execute('UPDATE island_tvs SET playlist = ?, idx = ?, started_ms = ?, paused_at = ?, updated_at = ? WHERE plot_id = ?', [
    JSON.stringify(tv.playlist),
    tv.idx,
    Math.max(0, tv.startedMs),
    tv.pausedAt,
    now(),
    plot.id,
  ])
  return readTv(db, plot.id, who)
}

// --- Reports and the admin ---

/** A visitor's report of the video on an island's TV, once per video per visitor. */
export async function reportTv(db, wallet, body) {
  const reporter = normalizeAddress(wallet)
  const plot = findPlot(body?.plot)
  const id = youtubeId(body?.video)
  if (!plot || !id) throw new LayoutError('Report a video on an island’s TV')
  const row = await readRow(db, plot.id)
  const video = row ? fromRow(row).playlist.find((entry) => entry.id === id) : null
  if (!video) throw new LayoutError('That video isn’t on this TV', 404)
  await db.execute('INSERT IGNORE INTO island_tv_reports (plot_id, reporter_address, video_id, title, created_at) VALUES (?, ?, ?, ?, ?)', [plot.id, reporter, id, video.title, now()])
  return { reported: true }
}

/** Every TV for the admin, with its open reports, most reported first. */
export async function listTvsForAdmin(db) {
  const [[tvs], [reports]] = await Promise.all([
    db.execute('SELECT t.*, p.name, p.owner_address FROM island_tvs t LEFT JOIN island_plots p ON p.plot_id = t.plot_id ORDER BY t.plot_id'),
    db.execute('SELECT * FROM island_tv_reports WHERE resolved_at IS NULL ORDER BY created_at DESC'),
  ]).catch((error) => {
    throw tvTablesMissing(error) ?? error
  })
  const at = Date.now()
  return tvs
    .map((row) => {
      const tv = fromRow(row)
      const open = reports.filter((report) => Number(report.plot_id) === Number(row.plot_id))
      return {
        plot: Number(row.plot_id),
        name: row.name || null,
        owner: row.owner_address,
        off: tv.off,
        playing: tv.off ? null : (tvNow(tv, at)?.video ?? null),
        playlist: tv.playlist,
        reports: open.map((report) => ({ id: Number(report.id), video: report.video_id, title: report.title, by: report.reporter_address, at: Number(report.created_at) })),
      }
    })
    .sort((a, b) => b.reports.length - a.reports.length || a.plot - b.plot)
}

/** The admin switches an island's TV off (or back on); its reports are settled either way. */
export async function setTvSwitchedOff(db, plotId, off) {
  const plot = findPlot(plotId)
  if (!plot) throw new LayoutError('That island does not exist', 404)
  const [changed] = await db.execute('UPDATE island_tvs SET switched_off = ?, updated_at = ? WHERE plot_id = ?', [off ? 1 : 0, now(), plot.id])
  if (!changed.affectedRows) throw new LayoutError('That island has no TV', 404)
  await db.execute('UPDATE island_tv_reports SET resolved_at = ? WHERE plot_id = ? AND resolved_at IS NULL', [now(), plot.id])
}

/** The admin dismisses one report, leaving the TV as it is. */
export async function dismissTvReport(db, id) {
  await db.execute('UPDATE island_tv_reports SET resolved_at = ? WHERE id = ? AND resolved_at IS NULL', [now(), Number(id)])
}
