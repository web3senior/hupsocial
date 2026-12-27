/**
 * @file lib/contentReportsServer.js
 * @description Keeping and deciding reports of what is not a post. Each kind says how to find the
 * thing a report names and how to take it down; the rest is the same for all of them. Server-only.
 */

import { CONTENT_DECISIONS, CONTENT_REPORT_REASON_MAX, introSubject, isContentReportKind } from '@/lib/contentReports'
import { albumPath, artistPath, songPath } from '@/config/music'
import { readIntro, removeIntro } from '@/lib/intro/server'
import { hideAlbum, hideArtist, hideSong, readAlbum, readArtist, readSong } from '@/lib/music/server'
import { deleteStorageAsset } from '@/lib/postStorageServer'

const PAGE_SIZE = 25
const STATUSES = ['pending', 'dismissed', 'actioned']

export class ContentReportError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

/* `find` answers null once the thing is gone or has been replaced. What it answers is shown to the
   admin: { owner, title?, text?, picture?, sound?, href }. */
const KINDS = {
  intro: {
    find: async (db, subject) => {
      const [address] = subject.split('@')
      const intro = await readIntro(db, address)
      if (!intro || introSubject(address, intro.updatedAt) !== subject) return null
      return { owner: address, text: intro.text, sound: intro.recording, href: `/${address}` }
    },
    takeDown: (db, subject) => removeIntro(db, subject.split('@')[0], { discard: deleteStorageAsset }),
  },
  song: {
    find: async (db, subject) => {
      const song = await readSong(db, subject)
      return song && { owner: song.owner, title: `“${song.title}” by ${song.artist.name}`, text: song.words, picture: song.cover, sound: song.audio, href: songPath(song.id) }
    },
    takeDown: (db, subject) => hideSong(db, Number(subject), { discard: deleteStorageAsset }),
  },
  album: {
    find: async (db, subject) => {
      const found = await readAlbum(db, subject)
      return found && { owner: found.album.owner, title: `“${found.album.title}” by ${found.album.artist.name}`, picture: found.album.picture, href: albumPath(found.album.id) }
    },
    // Without its songs, which have reports of their own
    takeDown: (db, subject) => hideAlbum(db, Number(subject)),
  },
  artist: {
    find: async (db, subject) => {
      const artist = await readArtist(db, subject)
      return artist && { owner: artist.owner, title: artist.name, text: artist.bio, picture: artist.picture, href: artistPath(artist.id) }
    },
    // With all songs and albums
    takeDown: (db, subject) => hideArtist(db, Number(subject), { discard: deleteStorageAsset }),
  },
}

const requireKind = (kind) => {
  if (!isContentReportKind(kind) || !KINDS[kind]) throw new ContentReportError('That cannot be reported here')
  return KINDS[kind]
}

/** Keeps one person's report of one thing. */
export async function fileContentReport(db, { kind, subject, reporter, categoryId, reason }) {
  const { find } = requireKind(kind)
  if (typeof subject !== 'string' || !subject || subject.length > 80) throw new ContentReportError('Say what you are reporting')
  const [[category]] = await db.execute('SELECT id FROM report_categories WHERE id = ? AND is_active = 1', [Number(categoryId) || 0])
  if (!category) throw new ContentReportError('Pick a reason')
  if (!(await find(db, subject))) throw new ContentReportError('That is not there any more', 404)

  const note = String(reason ?? '').trim().slice(0, CONTENT_REPORT_REASON_MAX) || null
  try {
    await db.execute(
      'INSERT INTO content_reports (kind, subject, reporter_address, category_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [kind, subject, reporter, category.id, note, Math.floor(Date.now() / 1000)],
    )
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new ContentReportError('You have already reported this', 409)
    throw error
  }
}

/** Reports for the admin, newest first, each with what it is about while that is still there. */
export async function listContentReports(db, { status, page }) {
  const wanted = STATUSES.includes(status) ? [status] : []
  const offset = (Math.max(1, Number.parseInt(page, 10) || 1) - 1) * PAGE_SIZE
  // One row past the page says whether another page exists
  const [rows] = await db.execute(
    `SELECT r.id, r.kind, r.subject, r.reporter_address, r.reason, r.status, r.created_at, c.category_name,
            (SELECT COUNT(*) FROM content_reports o WHERE o.kind = r.kind AND o.subject = r.subject) AS reports
     FROM content_reports r
     LEFT JOIN report_categories c ON c.id = r.category_id
     ${wanted.length ? 'WHERE r.status = ?' : ''}
     ORDER BY r.created_at DESC, r.id DESC
     LIMIT ${PAGE_SIZE + 1} OFFSET ${offset}`,
    wanted,
  )
  const [totals] = await db.execute('SELECT status, COUNT(*) AS total FROM content_reports GROUP BY status')
  const shown = rows.slice(0, PAGE_SIZE)
  const about = await Promise.all(shown.map(({ kind, subject }) => KINDS[kind]?.find(db, subject) ?? null))
  return {
    reports: shown.map((row, index) => ({ ...row, created_at: Number(row.created_at), reports: Number(row.reports), about: about[index] })),
    hasMore: rows.length > PAGE_SIZE,
    counts: Object.fromEntries(STATUSES.map((name) => [name, Number(totals.find((row) => row.status === name)?.total ?? 0)])),
  }
}

/** Takes the thing down or keeps it, for every report of it. */
export async function decideContentReport(db, { kind, subject, decision }) {
  const { takeDown } = requireKind(kind)
  // An intro replaced since the report is another intro, and nobody has reported that one
  if (decision === 'accept' && (await KINDS[kind].find(db, subject))) await takeDown(db, subject)
  const [result] = await db.execute('UPDATE content_reports SET status = ? WHERE kind = ? AND subject = ?', [
    CONTENT_DECISIONS[decision],
    kind,
    subject,
  ])
  return { status: CONTENT_DECISIONS[decision], updated: result.affectedRows }
}
