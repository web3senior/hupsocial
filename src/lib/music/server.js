/**
 * @file lib/music/server.js
 * @description AI music artists, their songs and albums: reading them, making them, taking in songs made
 * elsewhere, and the limits on that. Server-only. A song is made for a payment (lib/music/songShop.js), which is
 * taken under a lock; the making itself goes on after the request was answered, and is picked up again if a
 * restart cut it off.
 */

import { createHash, createHmac } from 'node:crypto'
import {
  ALBUM_SONGS_MAX,
  ALBUMS_EACH,
  ARTISTS_EACH,
  modelById,
  MUSIC_DEFAULTS,
  MUSIC_DOORS,
  MUSIC_LIMITS,
  SONG_MODELS,
  SONG_PRICE_MAX,
  SONG_PRICE_MIN,
  SONG_SECONDS_MIN,
  songPath,
  WAVE_BARS,
} from '@/config/music'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { ADMIN_WALLET } from '@/lib/chatSession'
import { readMp3, waveOf } from '@/lib/mp3'
import { whyNoSong, whyNoUpload } from '@/lib/music/allowance'
import { MusicError } from '@/lib/music/error'
import { songPrompt } from '@/lib/music/prompt'
import { lengthProblem } from '@/lib/music/rules'
import { StudioError, studioIsReady } from '@/lib/music/studio'

const PAGE_SIZE = 30
const LIKED_MAX = 300
// More than every album of one wallet can hold
const OWN_MAX = 1000
const DAY_SECONDS = 86_400
// While a song is made it gives a sign of life this often; a minute of silence means nobody is making it
const BEAT_MS = 15_000
const SILENT_SECONDS = 60
const ASK_AGAIN_MS = 5_000
const LONGEST_MAKING_MS = 10 * 60_000
// Made at the same time, for everyone together
const MAKING_AT_ONCE = 5
// The next try after a failed song costs its maker nothing, but Hup it does, so not without end
const FAILURES_A_DAY = 5

const now = () => Math.floor(Date.now() / 1000)
/** When today began. Everyone's day is the same one, in UTC. */
const dayStart = () => Math.floor(now() / DAY_SECONDS) * DAY_SECONDS

const isMissingTable = (error) => error?.code === 'ER_NO_SUCH_TABLE'
/** An empty answer before the migration, so the pages work without it. */
const orNothing = (nothing) => (error) => {
  if (!isMissingTable(error)) throw error
  console.warn('[MUSIC_TABLES_MISSING]: apply deploy/migrations/20261226-music.sql')
  return nothing
}

export const readId = (value) => (/^[1-9]\d{0,9}$/.test(String(value ?? '')) ? Number(value) : null)
const likeText = (text) => `%${text.replace(/[\\%_]/g, '\\$&')}%`

// --- Settings ---

const countBetween = (value, most, otherwise) => {
  const count = Number(value)
  return Number.isSafeInteger(count) && count >= 0 && count <= most ? count : otherwise
}

/** A price in dollars and whole cents, or `otherwise`. */
const priceFrom = (value, otherwise) => {
  const cents = Math.round(Number(value) * 100)
  return Math.abs(cents - Number(value) * 100) < 1e-6 && cents >= SONG_PRICE_MIN * 100 && cents <= SONG_PRICE_MAX * 100 ? cents / 100 : otherwise
}
const priceName = (model) => `price:${model}`

/** Where payments for music go, or undefined while this Hup has nowhere to take them. */
export const musicTreasury = () => process.env.MUSIC_TREASURY_ADDRESS || process.env.DECORATIONS_TREASURY_ADDRESS
/** Whether a song can be paid for on this deployment. */
export const songsAreOnSale = () => isEvmAddress(normalizeAddress(musicTreasury() || ''))

const isOne = (choices, id) => choices.some((choice) => choice.id === id)

/** What the admin set. `prices` is what one song costs its maker, in dollars, by the id of its music model. */
export async function readMusicSettings(db) {
  const [rows] = await db.execute('SELECT name, value FROM music_settings').catch(orNothing([[]]))
  const saved = Object.fromEntries(rows.map(({ name, value }) => [name, value]))
  return {
    door: isOne(MUSIC_DOORS, saved.door) ? saved.door : MUSIC_DEFAULTS.door,
    ...Object.fromEntries(Object.keys(MUSIC_LIMITS).map((name) => [name, countBetween(saved[name] ?? NaN, MUSIC_LIMITS[name], MUSIC_DEFAULTS[name])])),
    prices: Object.fromEntries(SONG_MODELS.map(({ id, priceUsd }) => [id, priceFrom(saved[priceName(id)], priceUsd)])),
  }
}

/**
 * What somebody can make and upload here, for the pages that invite them to.
 * @returns {Promise<{ priceUsd: number|null, uploads: number } | null>} `priceUsd` is the lowest price of a song
 *   made here, or null while none can be. All of it is null while it is open to nobody but the admin.
 */
export async function readMusicOffer(db) {
  const { door, total, uploads, prices } = await readMusicSettings(db)
  if (!studioIsReady() || door !== 'everyone') return null
  const priceUsd = total && songsAreOnSale() ? Math.min(...Object.values(prices)) : null
  return priceUsd || uploads ? { priceUsd, uploads } : null
}

export async function saveMusicSettings(db, wanted) {
  if (!isOne(MUSIC_DOORS, wanted?.door)) throw new MusicError('Pick who can make and upload songs')
  for (const name of Object.keys(MUSIC_LIMITS)) {
    if (countBetween(wanted[name], MUSIC_LIMITS[name], null) === null) throw new MusicError(`Use a whole number from 0 to ${MUSIC_LIMITS[name]}`)
  }
  const prices = SONG_MODELS.map(({ id, name }) => {
    const price = priceFrom(wanted.prices?.[id], null)
    if (price === null) throw new MusicError(`Use a price from $${SONG_PRICE_MIN} to $${SONG_PRICE_MAX} for ${name}`)
    return [priceName(id), price]
  })
  const at = now()
  await db.query('INSERT INTO music_settings (name, value, updated_at) VALUES ? ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)', [
    [...['door', ...Object.keys(MUSIC_LIMITS)].map((name) => [name, wanted[name]]), ...prices].map(([name, value]) => [name, String(value), at]),
  ])
  return readMusicSettings(db)
}

// --- Songs ---

const SONGS = `SELECT s.*, a.name AS artist_name, a.picture AS artist_picture, a.status AS artist_status, b.title AS album_title, b.picture AS album_picture
  FROM music_songs s JOIN music_artists a ON a.id = s.artist_id
  LEFT JOIN music_albums b ON b.id = s.album_id AND b.status = 'live'`
const IS_PUBLIC = `s.status = 'published' AND a.status = 'live'`

/** A song as lists and the player take it. */
const shapeSong = (row) => ({
  id: row.id,
  title: row.title,
  language: row.language,
  hasWords: row.words !== null,
  // Made with AI: every song made here, and of those from elsewhere what their owners say
  ai: Boolean(row.ai),
  // The music model it was made with, or null for one from elsewhere
  model: row.model,
  seconds: Number(row.seconds),
  wave: row.wave,
  audio: `/api/v1/music/songs/${row.id}/audio`,
  likes: row.likes,
  plays: row.plays,
  publishedAt: row.published_at,
  featuredUntil: row.featured_until > now() ? row.featured_until : null,
  owner: row.owner,
  artist: { id: row.artist_id, name: row.artist_name, picture: row.artist_picture },
  album: row.album_title === null ? null : { id: row.album_id, title: row.album_title },
  // Its own, or else that of its album, or else its artist
  cover: row.picture ?? row.album_picture ?? row.artist_picture,
})

/** The same for the one who made it, who also sees songs that are not out. */
const shapeOwnSong = (row) => ({
  ...shapeSong(row),
  words: row.words,
  picture: row.picture,
  albumPlace: row.album_place,
  status: row.status,
  problem: row.problem,
  createdAt: row.created_at,
  // Nobody else is told where a song that is not out can be heard
  audio: row.status === 'published' ? `/api/v1/music/songs/${row.id}/audio` : row.recording && new URL(row.recording).pathname,
})

const ORDERS = {
  new: 's.published_at DESC, s.id DESC',
  // What was played most in the last seven days, then what is liked most
  popular: 'COALESCE(week.plays, 0) DESC, s.likes DESC, s.plays DESC, s.published_at DESC, s.id DESC',
  // Paid spots. They all cost the same, so every hour deals them out anew
  featured: "CRC32(CONCAT(s.id, ':', UNIX_TIMESTAMP() DIV 3600)), s.id",
}
const WEEK = `LEFT JOIN (SELECT song_id, COUNT(*) AS plays FROM music_plays WHERE day > UTC_DATE() - INTERVAL 7 DAY GROUP BY song_id) week ON week.song_id = s.id`

/**
 * Songs that are out.
 * @param {{ sort?: string, search?: string, artist?: number, owner?: string, page?: number, limit?: number }} [wanted]
 */
export async function listSongs(db, { sort, search, artist, owner, page = 1, limit = PAGE_SIZE } = {}) {
  const order = Object.hasOwn(ORDERS, sort) ? sort : 'new'
  const where = [IS_PUBLIC]
  const values = []
  if (order === 'featured') where.push('s.featured_until > UNIX_TIMESTAMP()')
  if (artist) {
    where.push('s.artist_id = ?')
    values.push(artist)
  }
  if (owner) {
    where.push('s.owner = ?')
    values.push(normalizeAddress(owner))
  }
  if (search) {
    where.push('(s.title LIKE ? OR a.name LIKE ?)')
    values.push(likeText(search), likeText(search))
  }
  const offset = (Math.max(1, Math.min(200, Number.parseInt(page, 10) || 1)) - 1) * limit
  // One more than is shown says whether there is another page
  const [rows] = await db
    .execute(`${SONGS} ${order === 'popular' ? WEEK : ''} WHERE ${where.join(' AND ')} ORDER BY ${ORDERS[order]} LIMIT ${limit + 1} OFFSET ${offset}`, values)
    .catch(orNothing([[]]))
  return { songs: rows.slice(0, limit).map(shapeSong), hasMore: rows.length > limit }
}

const readSongRow = async (db, id) => {
  const [rows] = await db.execute(`${SONGS} WHERE s.id = ? AND s.status <> 'removed'`, [id]).catch(orNothing([[]]))
  return rows[0] ?? null
}

/** One song that is out, with its words, or null. */
export async function readSong(db, value) {
  const id = readId(value)
  const row = id && (await readSongRow(db, id))
  if (!row || row.status !== 'published' || row.artist_status !== 'live') return null
  return { ...shapeSong(row), words: row.words }
}

/** Where the sound of a song that is out is kept, or null. */
export async function songRecording(db, value) {
  const id = readId(value)
  const row = id && (await readSongRow(db, id))
  return row?.status === 'published' && row.artist_status === 'live' ? row.recording : null
}

/** One song of the wallet's own, whatever state it is in. */
export async function readOwnSong(db, owner, value) {
  const id = readId(value)
  const row = id && (await readSongRow(db, id))
  if (!row || row.owner !== normalizeAddress(owner)) throw new MusicError('That song is not there', 404)
  return shapeOwnSong(row)
}

/** The same, for a song that can be changed: one that is made and was not taken down. */
export async function readFinishedSong(db, owner, value) {
  const song = await readOwnSong(db, owner, value)
  if (song.status !== 'ready' && song.status !== 'published') throw new MusicError('That song cannot be changed now', 409)
  return song
}

// --- Artists ---

const shapeArtist = (row) => ({
  id: row.id,
  name: row.name,
  picture: row.picture,
  bio: row.bio,
  voice: row.voice,
  tone: row.tone,
  style: row.style,
  owner: row.owner,
  status: row.status,
  createdAt: row.created_at,
  // Where its tips go, or null when they go to the one who made it
  wallet: row.wallet,
  songs: Number(row.songs ?? 0),
  plays: Number(row.plays ?? 0),
  // An AI artist, unless every song that is out was made without AI
  ai: Boolean(Number(row.ai)),
})

const ARTISTS = `SELECT a.*, COUNT(s.id) AS songs, COALESCE(SUM(s.plays), 0) AS plays, COALESCE(MAX(s.ai), 1) AS ai
  FROM music_artists a LEFT JOIN music_songs s ON s.artist_id = a.id AND s.status = 'published'`

/** Artists with at least one song out, the most played first. */
export async function listArtists(db, { search, owner, page = 1, limit = PAGE_SIZE } = {}) {
  const offset = (Math.max(1, Math.min(200, Number.parseInt(page, 10) || 1)) - 1) * limit
  const where = ["a.status = 'live'"]
  const values = []
  if (search) {
    where.push('a.name LIKE ?')
    values.push(likeText(search))
  }
  if (owner) {
    where.push('a.owner = ?')
    values.push(normalizeAddress(owner))
  }
  const [rows] = await db
    .execute(`${ARTISTS} WHERE ${where.join(' AND ')} GROUP BY a.id HAVING songs > 0 ORDER BY plays DESC, a.id DESC LIMIT ${limit + 1} OFFSET ${offset}`, values)
    .catch(orNothing([[]]))
  return { artists: rows.slice(0, limit).map(shapeArtist), hasMore: rows.length > limit }
}

/** One artist, or null. */
export async function readArtist(db, value) {
  const id = readId(value)
  if (!id) return null
  const [rows] = await db.execute(`${ARTISTS} WHERE a.id = ? AND a.status = 'live' GROUP BY a.id`, [id]).catch(orNothing([[]]))
  return rows[0] ? shapeArtist(rows[0]) : null
}

export const ownArtistRow = async (db, owner, value) => {
  const id = readId(value)
  const [rows] = id ? await db.execute("SELECT * FROM music_artists WHERE id = ? AND owner = ? AND status <> 'removed'", [id, normalizeAddress(owner)]) : [[]]
  if (!rows[0]) throw new MusicError('That artist is not there', 404)
  if (rows[0].status === 'hidden') throw new MusicError('Hup took this artist down', 403)
  return rows[0]
}

const nameTaken = (name) => (error) => {
  if (error?.code === 'ER_DUP_ENTRY') throw new MusicError('There is already an artist with this name. Pick another one', 409, { name: 'There is already an artist with this name.' })
  throw error
}

/** The wallet entered for the tips of an artist. The maker's own is what they have without one. */
const tipWalletFor = (maker, { wallet }) => (wallet === maker ? null : wallet)

/** @param {object} values What checkArtist() accepted. */
export async function createArtist(db, owner, values) {
  const wallet = normalizeAddress(owner)
  const [[{ made }]] = await db.execute("SELECT COUNT(*) AS made FROM music_artists WHERE owner = ? AND status <> 'removed'", [wallet])
  if (made >= ARTISTS_EACH) throw new MusicError(`You can have up to ${ARTISTS_EACH} artists`, 403)
  const [{ insertId }] = await db
    .execute('INSERT INTO music_artists (owner, name, picture, bio, voice, tone, style, wallet, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [
      wallet,
      values.name,
      values.picture,
      values.bio,
      values.voice,
      values.tone,
      values.style,
      tipWalletFor(wallet, values),
      now(),
    ])
    .catch(nameTaken(values.name))
  return readArtist(db, insertId)
}

export async function updateArtist(db, owner, value, values) {
  const { id, owner: maker } = await ownArtistRow(db, owner, value)
  await db
    .execute('UPDATE music_artists SET name = ?, picture = ?, bio = ?, voice = ?, tone = ?, style = ?, wallet = ? WHERE id = ?', [
      values.name,
      values.picture,
      values.bio,
      values.voice,
      values.tone,
      values.style,
      tipWalletFor(maker, values),
      id,
    ])
    .catch(nameTaken(values.name))
  return readArtist(db, id)
}

// --- Albums ---

const shapeAlbum = (row) => ({
  id: row.id,
  title: row.title,
  picture: row.picture,
  owner: row.owner,
  status: row.status,
  artist: { id: row.artist_id, name: row.artist_name, picture: row.artist_picture },
  // Of the songs that are out
  songs: Number(row.songs),
  seconds: Number(row.seconds),
  plays: Number(row.plays),
  publishedAt: row.published_at,
})

const ALBUMS = `SELECT b.*, a.name AS artist_name, a.picture AS artist_picture, COUNT(s.id) AS songs, COALESCE(SUM(s.seconds), 0) AS seconds,
    COALESCE(SUM(s.plays), 0) AS plays, MIN(s.published_at) AS published_at, MAX(s.published_at) AS last_published_at
  FROM music_albums b JOIN music_artists a ON a.id = b.artist_id
  LEFT JOIN music_songs s ON s.album_id = b.id AND s.status = 'published'`
const IS_LIVE_ALBUM = `b.status = 'live' AND a.status = 'live'`

/**
 * Albums with at least one song out, the one that grew last first.
 * @param {{ search?: string, artist?: number, owner?: string, page?: number, limit?: number }} [wanted]
 */
export async function listAlbums(db, { search, artist, owner, page = 1, limit = PAGE_SIZE } = {}) {
  const where = [IS_LIVE_ALBUM]
  const values = []
  if (artist) {
    where.push('b.artist_id = ?')
    values.push(artist)
  }
  if (owner) {
    where.push('b.owner = ?')
    values.push(normalizeAddress(owner))
  }
  if (search) {
    where.push('(b.title LIKE ? OR a.name LIKE ?)')
    values.push(likeText(search), likeText(search))
  }
  const offset = (Math.max(1, Math.min(200, Number.parseInt(page, 10) || 1)) - 1) * limit
  const [rows] = await db
    .execute(`${ALBUMS} WHERE ${where.join(' AND ')} GROUP BY b.id HAVING songs > 0 ORDER BY last_published_at DESC, b.id DESC LIMIT ${limit + 1} OFFSET ${offset}`, values)
    .catch(orNothing([[]]))
  return { albums: rows.slice(0, limit).map(shapeAlbum), hasMore: rows.length > limit }
}

/** An album and its songs that are out, in their order, or null when there are none. */
export async function readAlbum(db, value) {
  const id = readId(value)
  if (!id) return null
  const [[album], [songs]] = await Promise.all([
    db.execute(`${ALBUMS} WHERE b.id = ? AND ${IS_LIVE_ALBUM} GROUP BY b.id HAVING songs > 0`, [id]),
    db.execute(`${SONGS} WHERE s.album_id = ? AND ${IS_PUBLIC} ORDER BY s.album_place, s.id`, [id]),
  ]).catch(orNothing([[[]], [[]]]))
  return album[0] ? { album: shapeAlbum(album[0]), songs: songs.map(shapeSong) } : null
}

/** One album of the wallet's own that can be changed: Hup did not take it down. */
export async function readOwnAlbum(db, owner, value) {
  const id = readId(value)
  const [rows] = id ? await db.execute(`${ALBUMS} WHERE b.id = ? AND b.owner = ? GROUP BY b.id`, [id, normalizeAddress(owner)]) : [[]]
  if (!rows[0]) throw new MusicError('That album is not there', 404)
  if (rows[0].status === 'hidden') throw new MusicError('Hup took this album down', 403)
  return shapeAlbum(rows[0])
}

const CAN_BE_IN = `owner = ? AND artist_id = ? AND status IN ('ready', 'published')`

/** Refuses songs that are not the wallet's own, not by this artist, or not made yet. */
const requireSongs = async (db, owner, artistId, songs) => {
  if (!songs.length) return
  const [[{ found }]] = await db.query(`SELECT COUNT(*) AS found FROM music_songs WHERE id IN (?) AND ${CAN_BE_IN}`, [songs, owner, artistId])
  if (found !== songs.length) throw new MusicError('One of these songs cannot be in this album. Reload the page and try again', 409)
}

/** Gives an album exactly these songs of its artist, in this order. In one step, so nobody sees half of it. */
const setAlbumSongs = async (db, id, songs, owner, artistId) => {
  if (!songs.length) {
    await db.execute('UPDATE music_songs SET album_id = NULL, album_place = 0 WHERE album_id = ?', [id])
    return
  }
  await db.query(
    `UPDATE music_songs SET album_id = IF(FIELD(id, ?) > 0, ?, NULL), album_place = FIELD(id, ?) WHERE album_id = ? OR (id IN (?) AND ${CAN_BE_IN})`,
    [songs, id, songs, id, songs, owner, artistId],
  )
}

/** @param {{ title: string, picture: string | null, songs: number[] }} values What checkAlbum() accepted. */
export async function createAlbum(db, owner, artistId, { title, picture, songs }) {
  const wallet = normalizeAddress(owner)
  const artist = await ownArtistRow(db, wallet, artistId)
  const [[{ made }]] = await db.execute("SELECT COUNT(*) AS made FROM music_albums WHERE owner = ? AND status = 'live'", [wallet])
  if (made >= ALBUMS_EACH) throw new MusicError(`You can have up to ${ALBUMS_EACH} albums`, 403)
  await requireSongs(db, wallet, artist.id, songs)
  const [{ insertId: id }] = await db.execute('INSERT INTO music_albums (artist_id, owner, title, picture, created_at) VALUES (?, ?, ?, ?, ?)', [artist.id, wallet, title, picture, now()])
  await setAlbumSongs(db, id, songs, wallet, artist.id)
  return readOwnAlbum(db, wallet, id)
}

export async function updateAlbum(db, owner, value, { title, picture, songs }) {
  const { id, artist, owner: wallet } = await readOwnAlbum(db, owner, value)
  await requireSongs(db, wallet, artist.id, songs)
  await db.execute("UPDATE music_albums SET title = ?, picture = ? WHERE id = ? AND status = 'live'", [title, picture, id])
  await setAlbumSongs(db, id, songs, wallet, artist.id)
  return readOwnAlbum(db, wallet, id)
}

/** Takes one of the wallet's own albums away, also one that Hup took down. Its songs stay. */
export async function removeAlbum(db, owner, value) {
  const id = readId(value)
  const [gone] = id ? await db.execute('DELETE FROM music_albums WHERE id = ? AND owner = ?', [id, normalizeAddress(owner)]) : [{}]
  if (!gone.affectedRows) throw new MusicError('That album is not there', 404)
  await setAlbumSongs(db, id, [])
}

/** Puts a finished song at the end of an album, or with null out of the one it is in. */
const moveSong = async (db, owner, song, value) => {
  if (value === null) {
    await db.execute('UPDATE music_songs SET album_id = NULL, album_place = 0 WHERE id = ?', [song.id])
    return
  }
  const album = await readOwnAlbum(db, owner, value)
  if (album.id === song.album?.id) return
  await requireSongs(db, album.owner, album.artist.id, [song.id])
  const [[{ count, last }]] = await db.execute('SELECT COUNT(*) AS count, COALESCE(MAX(album_place), 0) AS last FROM music_songs WHERE album_id = ?', [album.id])
  if (count >= ALBUM_SONGS_MAX) throw new MusicError(`An album has room for ${ALBUM_SONGS_MAX} songs`, 409)
  await db.execute('UPDATE music_songs SET album_id = ?, album_place = ? WHERE id = ?', [album.id, last + 1, song.id])
}

// --- Taking down ---

/* What is taken away is emptied, not deleted: the row still counts among the songs of its day. What Hup took down keeps its digest, so the same file cannot come back. */
const emptySongs = async (db, where, values, status, discard) => {
  const [rows] = await db.execute(`SELECT id, recording FROM music_songs WHERE ${where} AND status NOT IN ('removed', ?)`, [...values, status])
  if (!rows.length) return 0
  const ids = rows.map(({ id }) => id)
  const emptied = status === 'removed' ? ", title = '', words = NULL, digest = NULL" : ''
  await db.query(`UPDATE music_songs SET status = ?, recording = NULL, picture = NULL, album_id = NULL, album_place = 0, likes = 0${emptied} WHERE id IN (?)`, [status, ids])
  await db.query('DELETE FROM music_likes WHERE song_id IN (?)', [ids])
  for (const { recording } of rows) {
    if (recording) await discard(recording).catch((error) => console.error('[MUSIC_DISCARD]:', error.message))
  }
  return rows.length
}

/** Takes one of the wallet's own songs away for good, its recording with it. */
export async function removeSong(db, owner, value, { discard }) {
  const { id, status } = await readOwnSong(db, owner, value)
  if (status === 'hidden') throw new MusicError('Hup took this song down', 403)
  await emptySongs(db, 'id = ?', [id], 'removed', discard)
}

/** Takes one of the wallet's own artists away for good, with all songs and albums. */
export async function removeArtist(db, owner, value, { discard }) {
  const { id } = await ownArtistRow(db, owner, value)
  await db.execute("UPDATE music_artists SET status = 'removed', name = NULL, picture = NULL, bio = '' WHERE id = ?", [id])
  await emptySongs(db, 'artist_id = ?', [id], 'removed', discard)
  await db.execute('DELETE FROM music_albums WHERE artist_id = ?', [id])
}

/** The admin's side of the same: what was reported is hidden, and its maker is told so. */
export const hideSong = (db, id, { discard }) => emptySongs(db, 'id = ?', [id], 'hidden', discard)

const hideAlbums = (db, where, id) => db.execute(`UPDATE music_albums SET status = 'hidden', picture = NULL WHERE ${where} AND status = 'live'`, [id])

export async function hideArtist(db, id, { discard }) {
  await db.execute("UPDATE music_artists SET status = 'hidden' WHERE id = ? AND status = 'live'", [id])
  await emptySongs(db, 'artist_id = ?', [id], 'hidden', discard)
  await hideAlbums(db, 'artist_id = ?', id)
}

/** An album only holds songs together: they stay, and can go into another one. */
export async function hideAlbum(db, id) {
  await hideAlbums(db, 'id = ?', id)
  await setAlbumSongs(db, id, [])
}

// --- Likes and plays ---

export async function likeSong(db, wallet, value, liked) {
  const song = await readSong(db, value)
  if (!song) throw new MusicError('That song is not there any more', 404)
  const who = normalizeAddress(wallet)
  if (liked) await db.execute('INSERT IGNORE INTO music_likes (wallet_address, song_id, created_at) VALUES (?, ?, ?)', [who, song.id, now()])
  else await db.execute('DELETE FROM music_likes WHERE wallet_address = ? AND song_id = ?', [who, song.id])
  await db.execute('UPDATE music_songs SET likes = (SELECT COUNT(*) FROM music_likes WHERE song_id = ?) WHERE id = ?', [song.id, song.id])
  const [[{ likes }]] = await db.execute('SELECT likes FROM music_songs WHERE id = ?', [song.id])
  return { liked, likes }
}

/** The songs a wallet likes, the last one first. Likes are public, as they are on posts. */
export async function listLiked(db, wallet) {
  const [rows] = await db
    .execute(`${SONGS} JOIN music_likes l ON l.song_id = s.id WHERE l.wallet_address = ? AND ${IS_PUBLIC} ORDER BY l.created_at DESC, s.id DESC LIMIT ${LIKED_MAX}`, [
      normalizeAddress(wallet),
    ])
    .catch(orNothing([[]]))
  return rows.map(shapeSong)
}

const PLAYS_KEPT_DAYS = 30

/**
 * Counts that someone heard a song, once a day for each listener.
 * @param {string} listener Whatever tells one listener from another; only a hash of it is kept.
 */
export async function countPlay(db, value, listener) {
  const song = await readSong(db, value)
  if (!song) return false
  const day = new Date().toISOString().slice(0, 10)
  const secret = process.env.CHAT_SESSION_SECRET || process.env.EMAIL_AUTH_SECRET || ''
  const mark = createHmac('sha256', secret).update(`${day}:${listener}`).digest('hex').slice(0, 32)
  const [added] = await db.execute('INSERT IGNORE INTO music_plays (day, song_id, listener) VALUES (?, ?, ?)', [day, song.id, mark])
  if (!added.affectedRows) return false
  await db.execute('UPDATE music_songs SET plays = plays + 1 WHERE id = ?', [song.id])
  if (Math.random() < 0.01) await db.execute(`DELETE FROM music_plays WHERE day < UTC_DATE() - INTERVAL ${PLAYS_KEPT_DAYS} DAY LIMIT 5000`)
  return true
}

// --- What somebody may make and upload ---

const EMPTY_ALLOWANCE = { why: 'studio', paid: 0, prices: {}, making: 0, makingInAll: 0, artistsAllowed: 0, uploads: { why: 'studio', left: 0, each: 0 } }

/**
 * What a wallet can make and upload now, and if nothing, why (lib/music/allowance.js says it in words). Each
 * song made here is paid for; one that is paid already can still be made when no more are sold. Songs from
 * elsewhere cost nothing but room, so only the ones that are here count.
 * @returns {Promise<{ why: null|'closed'|'studio'|'everyone'|'failures', paid: number, prices: Object<string, number>,
 *   making: number, makingInAll: number, artistsAllowed: number,
 *   uploads: { why: null|'closed'|'studio'|'used', left: number, each: number } }>} `paid` is how many songs are
 *   paid for and not made.
 */
export async function readAllowance(db, owner) {
  const wallet = normalizeAddress(owner)
  const settings = await readMusicSettings(db)
  const today = dayStart()
  const [[[all]], [[own]], [[orders]]] = await Promise.all([
    db.execute("SELECT COALESCE(SUM(paid = 1 OR status = 'making'), 0) AS made, COALESCE(SUM(status = 'making'), 0) AS making FROM music_songs WHERE created_at >= ?", [today]),
    db.execute(
      `SELECT COALESCE(SUM(status = 'making'), 0) AS making, COALESCE(SUM(status = 'failed' AND created_at >= ?), 0) AS failed,
              COALESCE(SUM(model IS NULL AND status <> 'removed'), 0) AS uploaded
       FROM music_songs WHERE owner = ?`,
      [today, wallet],
    ),
    db.execute('SELECT COUNT(*) AS paid FROM music_song_orders WHERE buyer = ? AND paid_at IS NOT NULL AND song_id IS NULL', [wallet]),
  ])
  const paid = Number(orders.paid)
  const roomLeft = Math.max(0, settings.uploads - Number(own.uploaded))

  let shut = null
  if (!studioIsReady()) shut = 'studio'
  else if (settings.door !== 'everyone' && !(settings.door === 'admin' && ADMIN_WALLET && wallet === ADMIN_WALLET)) shut = 'closed'

  const whyNoSale = () => {
    if (shut) return shut
    if (!settings.total) return 'closed'
    if (!songsAreOnSale()) return 'studio'
    return Number(all.made) < settings.total ? null : 'everyone'
  }
  let why = paid ? null : whyNoSale()
  if (!studioIsReady()) why = 'studio'
  else if (!why && Number(own.failed) >= FAILURES_A_DAY) why = 'failures'

  return {
    why,
    paid,
    prices: settings.prices,
    making: Number(own.making),
    makingInAll: Number(all.making),
    artistsAllowed: ARTISTS_EACH,
    uploads: { why: settings.uploads ? (shut ?? (roomLeft ? null : 'used')) : 'closed', left: shut ? 0 : roomLeft, each: settings.uploads },
  }
}

/** Throws when the wallet cannot make a song now. */
export const requireAllowance = (allowance) => {
  if (allowance.why) throw new MusicError(whyNoSong(allowance), allowance.why === 'studio' ? 503 : 403)
}

/** Throws when the wallet cannot upload a song now. */
export const requireUploads = (allowance) => {
  if (allowance.uploads.why) throw new MusicError(whyNoUpload(allowance), allowance.uploads.why === 'studio' ? 503 : 403)
}

/** A wallet's artists, songs and albums, and what it may still make. */
export async function readMine(db, owner) {
  const wallet = normalizeAddress(owner)
  const [[artists], [songs], [albums], [tips], allowance] = await Promise.all([
    db.execute(`${ARTISTS} WHERE a.owner = ? AND a.status <> 'removed' GROUP BY a.id ORDER BY a.id`, [wallet]),
    // Those in an album come first, so that none of them is ever left out: an album is saved with all its songs
    db.execute(`${SONGS} WHERE s.owner = ? AND s.status <> 'removed' ORDER BY s.album_id IS NULL, s.created_at DESC, s.id DESC LIMIT ${OWN_MAX}`, [wallet]),
    db.execute(`${ALBUMS} WHERE b.owner = ? AND a.status <> 'removed' GROUP BY b.id ORDER BY b.id DESC`, [wallet]),
    db.execute('SELECT artist_id, COALESCE(SUM(usd), 0) AS usd FROM music_tips WHERE owner = ? GROUP BY artist_id', [wallet]),
    readAllowance(db, wallet),
  ]).catch(orNothing([[[]], [[]], [[]], [[]], EMPTY_ALLOWANCE]))
  songs.sort((one, other) => other.created_at - one.created_at || other.id - one.id)
  const tipped = new Map(tips.map(({ artist_id: id, usd }) => [id, Number(usd)]))
  return { artists: artists.map((row) => ({ ...shapeArtist(row), tippedUsd: tipped.get(row.id) ?? 0 })), songs: songs.map(shapeOwnSong), albums: albums.map(shapeAlbum), allowance }
}

// --- Making ---

/** One at a time across every process, so two requests cannot both take the last song. */
const inTurn = async (db, work) => {
  const connection = await db.getConnection()
  try {
    const [[{ mine }]] = await connection.query("SELECT GET_LOCK('hup-music-make', 10) AS mine")
    if (!mine) throw new MusicError('Many songs are being started right now. Try again in a moment', 503)
    try {
      return await work(connection)
    } finally {
      await connection.query("DO RELEASE_LOCK('hup-music-make')")
    }
  } finally {
    connection.release()
  }
}

const requireFreeStudio = (allowance) => {
  requireAllowance(allowance)
  if (allowance.making) throw new MusicError('Your last song is still being made. Wait for it first', 409)
  if (allowance.makingInAll >= MAKING_AT_ONCE) throw new MusicError('The studio is full. Try again in a minute', 503)
}

/** Throws when a song could not be started now, so that nobody pays for it. */
export const requireStart = async (db, owner, artistId) => {
  await ownArtistRow(db, owner, artistId)
  requireFreeStudio(await readAllowance(db, owner))
}

/** The order that pays for a song: the one that was just paid, or any that was paid and is not used. */
const orderFor = async (db, wallet, model, orderId) => {
  const { prices } = await readMusicSettings(db)
  const [[order]] = await db.execute(
    `SELECT id FROM music_song_orders
     WHERE buyer = ? AND paid_at IS NOT NULL AND song_id IS NULL AND ${orderId ? 'id = ?' : '(model = ? OR price_usd >= ?)'} ORDER BY paid_at LIMIT 1`,
    orderId ? [wallet, orderId] : [wallet, model, prices[model]],
  )
  if (!order) throw new MusicError('This song is not paid yet', 402)
  return order.id
}

/**
 * Starts a song that is paid for. makeSong() does the rest.
 * @param {object} values What checkSong() accepted.
 * @param {{ orderId?: string }} [payment] The order to take. Without it, any that is paid and not used.
 * @returns {Promise<object>} The song as its maker sees it.
 */
export async function startSong(db, owner, artistId, values, { orderId } = {}) {
  const wallet = normalizeAddress(owner)
  const artist = await ownArtistRow(db, wallet, artistId)
  const id = await inTurn(db, async (connection) => {
    const paidBy = await orderFor(connection, wallet, values.model, orderId)
    requireFreeStudio(await readAllowance(connection, wallet))
    const at = now()
    // Together or not at all: no song without its payment, and no payment lost without a song
    await connection.beginTransaction()
    try {
      const [{ insertId }] = await connection.execute(
        'INSERT INTO music_songs (artist_id, owner, title, language, words, model, created_at, worked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [artist.id, wallet, values.title, values.language, values.words, values.model, at, at],
      )
      await connection.execute('UPDATE music_song_orders SET song_id = ?, song = NULL WHERE id = ?', [insertId, paidBy])
      await connection.commit()
      return insertId
    } catch (error) {
      await connection.rollback().catch(() => {})
      throw error
    }
  })
  return readOwnSong(db, wallet, id)
}

/**
 * Marks a song that is being made as failed, and gives its payment back for another try.
 * @returns {Promise<boolean>} False when it was not being made any more.
 */
const failSong = async (db, id, problem, { free = false, where = '' } = {}) => {
  const [failed] = await db.execute(
    `UPDATE music_songs s LEFT JOIN music_song_orders o ON o.song_id = s.id
     SET s.status = 'failed', s.problem = ?, o.song_id = NULL${free ? ', s.paid = 0' : ''} WHERE s.id = ? AND s.status = 'making'${where}`,
    [problem, id],
  )
  return failed.affectedRows > 0
}

/** Tells the same recording from any other. */
const digestOf = (sound) => createHash('sha256').update(sound).digest('hex')

/** Refuses a recording that is on Hup already, or was taken down here. */
const requireNew = async (db, wallet, digest) => {
  const [rows] = await db.execute("SELECT owner, title, status FROM music_songs WHERE digest = ? AND status IN ('ready', 'published', 'hidden')", [digest])
  if (rows.some(({ status }) => status === 'hidden')) throw new MusicError('Hup took this song down before, so it cannot come back', 403)
  const own = rows.find(({ owner }) => owner === wallet)
  if (own) throw new MusicError(`You have this one here already, as “${own.title}”`, 409)
  if (rows.some(({ status }) => status === 'published')) throw new MusicError('Somebody else has this song on Hup. If it is yours, report theirs', 409)
}

/**
 * Takes in a song that was made elsewhere. Nobody but its owner hears it until they publish it.
 * @param {object} values What checkUpload() accepted.
 * @param {Buffer} file The MP3.
 * @param {Object} outside What is not this file's own, handed in so it can be tried without them.
 * @param {(text: string) => Promise<void>} outside.checkWords Refuses words Hup does not publish.
 * @param {(song: Buffer) => Promise<string>} outside.store Puts an MP3 in Hup's storage.
 * @param {(uri: string) => Promise<void>} outside.discard Deletes it from there.
 * @returns {Promise<object>} The song as its owner sees it.
 */
export async function addUpload(db, owner, artistId, values, file, { checkWords, store, discard }) {
  const wallet = normalizeAddress(owner)
  const artist = await ownArtistRow(db, wallet, artistId)
  // Asked again when the song is taken in, under a lock; here it saves the work
  requireUploads(await readAllowance(db, wallet))
  const sound = readMp3(file)
  const problem = sound ? lengthProblem(sound.seconds) : 'Hup could not read that file. Save it as an MP3 and try again.'
  if (problem) throw new MusicError(problem, 422, { file: problem })
  const digest = digestOf(file)
  await requireNew(db, wallet, digest)
  await checkWords([values.title, values.words].filter(Boolean).join('\n\n'))

  const recording = await store(file)
  try {
    const id = await inTurn(db, async (connection) => {
      requireUploads(await readAllowance(connection, wallet))
      const at = now()
      const [{ insertId }] = await connection.execute(
        `INSERT INTO music_songs (artist_id, owner, title, language, words, status, model, ai, recording, digest, seconds, wave, created_at, worked_at)
         VALUES (?, ?, ?, ?, ?, 'ready', NULL, ?, ?, ?, ?, ?, ?, ?)`,
        [artist.id, wallet, values.title, values.language, values.words, values.ai, recording, digest, sound.seconds.toFixed(1), waveOf(sound.loudness, WAVE_BARS), at, at],
      )
      return insertId
    })
    return await readOwnSong(db, wallet, id)
  } catch (error) {
    await discard(recording).catch((failure) => console.error('[MUSIC_DISCARD]:', failure.message))
    throw error
  }
}

const notify = async (db, song, { action, title, message }) => {
  await db
    .execute(
      `INSERT INTO notifications (recipient_wallet_address, action_type, entity_type, entity_id, title, message, action_url, data, push_status, email_status)
       VALUES (?, ?, 'song', ?, ?, ?, ?, ?, 'pending', 'skipped')`,
      [song.owner, action, String(song.id), title, message, `/music/yours?song=${song.id}`, JSON.stringify({ songId: song.id, offchain: true })],
    )
    .catch((error) => console.warn('[MUSIC_NOTIFY]:', error.message))
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Makes a song that was started: orders it, waits for it, checks it and keeps it. Never throws; a song
 * that cannot be made says why on its own row.
 * @param {Object} outside What is not this file's own, handed in so it can be tried without them.
 * @param {(model: string, prompt: string) => Promise<{id: string|null, url: string|null}>} outside.order
 * @param {(id: string) => Promise<{id: string|null, url: string|null}>} outside.ask
 * @param {(url: string) => Promise<Buffer>} outside.fetchSong
 * @param {(song: Buffer) => Promise<string>} outside.store Puts an MP3 in Hup's storage.
 * @param {(uri: string) => Promise<void>} outside.discard Deletes it from there.
 */
export async function makeSong(db, id, { order, ask, fetchSong, store, discard, wait = ASK_AGAIN_MS }) {
  const beat = setInterval(() => db.execute('UPDATE music_songs SET worked_at = ? WHERE id = ?', [now(), id]).catch(() => {}), BEAT_MS)
  let song = null
  try {
    const [[row]] = await db.execute(`SELECT s.*, a.voice, a.tone, a.style FROM music_songs s JOIN music_artists a ON a.id = s.artist_id WHERE s.id = ? AND s.status = 'making'`, [id])
    if (!row) return
    song = row

    const until = Date.now() + LONGEST_MAKING_MS
    let made = { id: song.provider_id, url: null }
    if (!made.id) {
      // Counted as paid from here: if nobody hears the answer, the money may still be spent
      await db.execute('UPDATE music_songs SET paid = 1 WHERE id = ?', [id])
      made = await order(song.model, songPrompt(song, song))
      if (made.id) await db.execute('UPDATE music_songs SET provider_id = ? WHERE id = ?', [made.id.slice(0, 128), id])
    }
    while (!made.url) {
      if (!made.id || Date.now() > until) throw new StudioError('It took too long. Try again')
      await pause(wait)
      made = { ...(await ask(made.id)), id: made.id }
    }

    const file = await fetchSong(made.url)
    const sound = readMp3(file)
    if (!sound || sound.seconds < SONG_SECONDS_MIN) throw new StudioError('The song came back broken. Try again')
    const recording = await store(file)
    const [kept] = await db.execute("UPDATE music_songs SET status = 'ready', recording = ?, digest = ?, seconds = ?, wave = ? WHERE id = ? AND status = 'making'", [
      recording,
      digestOf(file),
      sound.seconds.toFixed(1),
      waveOf(sound.loudness, WAVE_BARS),
      id,
    ])
    // Taken away while it was being made
    if (!kept.affectedRows) await discard(recording)
    else await notify(db, song, { action: 'song_ready', title: 'Your song is ready', message: `Your song “${song.title}” is ready. Listen to it, then publish it.` })
  } catch (error) {
    const isKnown = error instanceof StudioError || error instanceof MusicError
    if (!isKnown) console.error('[MUSIC_MAKE]:', error?.message ?? error)
    const problem = isKnown ? error.message : 'Something went wrong while it was being made. Try again'
    const hasFailed = await failSong(db, id, problem, { free: error?.free }).catch(() => false)
    if (song && hasFailed) await notify(db, song, { action: 'song_failed', title: 'Your song could not be made', message: `“${song.title}” could not be made. ${problem}. You do not pay for the next try.` })
  } finally {
    clearInterval(beat)
  }
}

/**
 * Picks up songs whose making was cut off, by a restart for one. With an order at the music model it is
 * asked for again; without one there is nothing to ask for, and the next try is free.
 * @param {(id: number) => void} make Goes on with a song.
 */
export async function resumeSongs(db, make) {
  const at = now()
  const [rows] = await db.execute("SELECT id, provider_id FROM music_songs WHERE status = 'making' AND worked_at < ? LIMIT 10", [at - SILENT_SECONDS]).catch(orNothing([[]]))
  for (const { id, provider_id: order } of rows) {
    if (order) {
      // Whoever moves the mark has it; another process finds it moved
      const [mine] = await db.execute("UPDATE music_songs SET worked_at = ? WHERE id = ? AND status = 'making' AND worked_at < ?", [at, id, at - SILENT_SECONDS])
      if (mine.affectedRows) make(id)
    } else {
      await failSong(db, id, 'Making it was interrupted. Try again', { where: ' AND s.provider_id IS NULL' })
    }
  }
}

/**
 * Changes a finished song, puts it out or takes it back in. What is not given stays as it is.
 * @param {Object} change
 * @param {string} [change.title]
 * @param {string | null} [change.words] As people read them; the singing stays. Null for none, of a song from elsewhere.
 * @param {string} [change.language] Of a song from elsewhere, as is
 * @param {boolean} [change.ai] whether it was made with AI.
 * @param {string | null} [change.picture]
 * @param {number | { title: string } | null} [change.album] One there is, a new one, or none.
 * @param {boolean} [change.published]
 */
export async function updateSong(db, owner, value, { title, words, language, ai, picture, album, published }) {
  const song = await readFinishedSong(db, owner, value)
  // First what can still be refused, so that nothing is saved by half
  if (album?.title) await createAlbum(db, owner, song.artist.id, { title: album.title, picture: null, songs: [song.id] })
  else if (album !== undefined) await moveSong(db, owner, song, album)
  const changed = Object.entries({ title, words, language, ai, picture }).filter(([, to]) => to !== undefined)
  if (changed.length) {
    await db.execute(`UPDATE music_songs SET ${changed.map(([column]) => `${column} = ?`).join(', ')} WHERE id = ? AND status IN ('ready', 'published')`, [...changed.map(([, to]) => to), song.id])
  }
  // The day it first came out stays, so taking it in and putting it out again is no way back to the top
  if (published === true) await db.execute("UPDATE music_songs SET status = 'published', published_at = COALESCE(published_at, ?) WHERE id = ? AND status = 'ready'", [now(), song.id])
  if (published === false) await db.execute("UPDATE music_songs SET status = 'ready' WHERE id = ? AND status = 'published'", [song.id])
  return readOwnSong(db, owner, song.id)
}

// --- For the admin ---

/** How many songs were made and what they cost: today, in the last 30 days, and ever. */
const readMade = async (db) => {
  const [rows] = await db
    .execute('SELECT model, SUM(created_at >= ?) AS today, SUM(created_at >= ?) AS month, COUNT(*) AS ever FROM music_songs WHERE paid = 1 GROUP BY model', [dayStart(), now() - 30 * DAY_SECONDS])
    .catch(orNothing([[]]))
  const over = (span) => ({
    count: rows.reduce((sum, row) => sum + Number(row[span]), 0),
    usd: rows.reduce((sum, row) => sum + Number(row[span]) * (modelById(row.model)?.costUsd ?? 0), 0),
  })
  return { today: over('today'), month: over('month'), ever: over('ever') }
}

/** The settings, what has been made and spent, and the latest songs with what went wrong. */
export async function readMusicOverview(db) {
  const settings = await readMusicSettings(db)
  const made = await readMade(db)
  const [[counts]] = await db
    .execute(
      `SELECT COALESCE(SUM(status = 'published'), 0) AS published, COALESCE(SUM(plays), 0) AS plays,
              COALESCE(SUM(model IS NULL AND status <> 'removed'), 0) AS uploads
       FROM music_songs`,
    )
    .catch(orNothing([[{ published: 0, plays: 0, uploads: 0 }]]))
  const [[{ artists }]] = await db.execute("SELECT COUNT(*) AS artists FROM music_artists WHERE status = 'live'").catch(orNothing([[{ artists: 0 }]]))
  const [[money]] = await db
    .execute(
      `SELECT (SELECT COUNT(*) FROM music_feature_orders WHERE tx_hash IS NOT NULL) AS spots,
              (SELECT COALESCE(SUM(price_usd), 0) FROM music_feature_orders WHERE tx_hash IS NOT NULL) AS spotsUsd,
              (SELECT COUNT(*) FROM music_songs WHERE featured_until > UNIX_TIMESTAMP()) AS spotsNow,
              (SELECT COUNT(*) FROM music_song_orders WHERE paid_at IS NOT NULL) AS sold,
              (SELECT COALESCE(SUM(price_usd), 0) FROM music_song_orders WHERE paid_at IS NOT NULL) AS soldUsd,
              (SELECT COUNT(*) FROM music_song_orders WHERE paid_at IS NOT NULL AND song_id IS NULL) AS waiting,
              (SELECT COUNT(*) FROM music_tips) AS tips,
              (SELECT COALESCE(SUM(usd), 0) FROM music_tips) AS tipsUsd`,
    )
    .catch(orNothing([[{ spots: 0, spotsUsd: 0, spotsNow: 0, sold: 0, soldUsd: 0, waiting: 0, tips: 0, tipsUsd: 0 }]]))
  const [latest] = await db.execute(`${SONGS} WHERE s.status <> 'removed' ORDER BY s.id DESC LIMIT 12`).catch(orNothing([[]]))
  return {
    settings,
    ready: studioIsReady(),
    songsAreOnSale: songsAreOnSale(),
    made,
    counts: { ...Object.fromEntries(Object.entries({ ...counts, ...money }).map(([name, value]) => [name, Number(value)])), artists: Number(artists) },
    latest: latest.map((row) => ({ id: row.id, title: row.title, artist: row.artist_name, owner: row.owner, status: row.status, model: row.model, problem: row.problem, createdAt: row.created_at, href: row.status === 'published' ? songPath(row.id) : null })),
  }
}
