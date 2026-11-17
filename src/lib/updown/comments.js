/**
 * @file lib/updown/comments.js
 * @description Comments under an Up or Down market (/predict/updown), one thread per market id in
 * the HupUpDown contract on LUKSO. The same model as a launchpad coin's comments
 * (lib/launchpad/comments.js): authors are chat_users rows, so the one wallet sign-in that serves
 * Hup's chat serves these too; a comment is a top-level line or a reply, nested one level. The
 * table is created on first use. Server-only.
 */

import pool from '@/lib/db'

export const COMMENT_MAX_CHARS = 1000
export const PAGE_SIZE = 20
const REPLIES_SHOWN = 50
const RATE_WINDOW_S = 60
const RATE_LIMIT = 6

let ready = null

/** Creates updown_comments once per server process; a failed attempt retries on the next request. */
function ensureTable() {
  if (!ready) {
    ready = pool
      .query(
        `CREATE TABLE IF NOT EXISTS updown_comments (
          id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
          market_id   INT UNSIGNED    NOT NULL COMMENT 'HupUpDown market id on LUKSO',
          author_id   INT UNSIGNED    NOT NULL,
          parent_id   BIGINT UNSIGNED NULL,
          body        TEXT            NOT NULL,
          created_at  DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          deleted_at  DATETIME(3)     NULL,
          PRIMARY KEY (id),
          KEY idx_updown_comments_market (market_id, parent_id, id),
          KEY idx_updown_comments_author (author_id, created_at),
          CONSTRAINT fk_updown_comments_author FOREIGN KEY (author_id) REFERENCES chat_users (id) ON DELETE CASCADE
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Up or Down: comments under each market'`
      )
      .catch((error) => {
        ready = null
        throw error
      })
  }
  return ready
}

const db = {
  query: async (...args) => {
    await ensureTable()
    return pool.query(...args)
  },
}

const shape = (row) => ({
  id: Number(row.id),
  author: row.author,
  parentId: row.parent_id ? Number(row.parent_id) : null,
  body: row.body,
  createdAt: row.created_at,
})

/**
 * A page of a market's top-level comments, newest first, each with its replies oldest first.
 * @param {number} marketId
 * @param {{before?: number}} [options] the id to page back from
 */
export async function listComments(marketId, { before = 0 } = {}) {
  const [top] = await db.query(
    `SELECT c.id, c.parent_id, c.body, c.created_at, u.wallet AS author
       FROM updown_comments c JOIN chat_users u ON u.id = c.author_id
      WHERE c.market_id = ? AND c.parent_id IS NULL AND c.deleted_at IS NULL ${before > 0 ? 'AND c.id < ?' : ''}
      ORDER BY c.id DESC LIMIT ${PAGE_SIZE + 1}`,
    before > 0 ? [marketId, before] : [marketId]
  )
  const page = top.slice(0, PAGE_SIZE).map(shape)
  const ids = page.map((comment) => comment.id)
  const replies = ids.length
    ? (
        await db.query(
          `SELECT c.id, c.parent_id, c.body, c.created_at, u.wallet AS author
             FROM updown_comments c JOIN chat_users u ON u.id = c.author_id
            WHERE c.parent_id IN (?) AND c.deleted_at IS NULL ORDER BY c.id ASC LIMIT ${ids.length * REPLIES_SHOWN}`,
          [ids]
        )
      )[0].map(shape)
    : []
  for (const comment of page) comment.replies = replies.filter((reply) => reply.parentId === comment.id)

  const [[count]] = await db.query('SELECT COUNT(*) AS n FROM updown_comments WHERE market_id = ? AND deleted_at IS NULL', [marketId])
  return { comments: page, hasMore: top.length > PAGE_SIZE, total: Number(count.n) }
}

/** Adds a comment or a reply for a signed-in author; checks length, rate and the parent. */
export async function addComment(marketId, authorId, { body, parentId = null }) {
  const text = typeof body === 'string' ? body.trim() : ''
  if (!text) return { error: 'Write something first', status: 400 }
  if (text.length > COMMENT_MAX_CHARS) return { error: `Comments are capped at ${COMMENT_MAX_CHARS} characters`, status: 400 }

  let parent = null
  if (parentId != null) {
    const id = Number(parentId)
    const [[row]] =
      Number.isInteger(id) && id > 0
        ? await db.query('SELECT id, parent_id FROM updown_comments WHERE id = ? AND market_id = ? AND deleted_at IS NULL LIMIT 1', [id, marketId])
        : [[null]]
    if (!row) return { error: 'That comment is gone', status: 400 }
    // A reply to a reply joins the thread it belongs to, so threads stay one level deep
    parent = row.parent_id ? Number(row.parent_id) : Number(row.id)
  }

  const [[recent]] = await db.query('SELECT COUNT(*) AS n FROM updown_comments WHERE author_id = ? AND created_at > NOW(3) - INTERVAL ? SECOND', [
    authorId,
    RATE_WINDOW_S,
  ])
  if (Number(recent.n) >= RATE_LIMIT) return { error: 'Slow down a little', status: 429 }

  const [result] = await db.query('INSERT INTO updown_comments (market_id, author_id, parent_id, body) VALUES (?, ?, ?, ?)', [marketId, authorId, parent, text])
  const [[row]] = await db.query(
    'SELECT c.id, c.parent_id, c.body, c.created_at, u.wallet AS author FROM updown_comments c JOIN chat_users u ON u.id = c.author_id WHERE c.id = ?',
    [result.insertId]
  )
  return { comment: { ...shape(row), replies: [] } }
}

/** Takes back the author's own comment; its replies go with it from view. */
export async function deleteComment(marketId, authorId, commentId) {
  const id = Number(commentId)
  if (!Number.isInteger(id) || id <= 0) return { error: 'A comment id is required', status: 400 }
  const [result] = await db.query('UPDATE updown_comments SET deleted_at = NOW(3) WHERE id = ? AND market_id = ? AND author_id = ? AND deleted_at IS NULL', [
    id,
    marketId,
    authorId,
  ])
  if (!result.affectedRows) return { error: 'You can only delete your own comments', status: 403 }
  await db.query('UPDATE updown_comments SET deleted_at = NOW(3) WHERE parent_id = ? AND deleted_at IS NULL', [id])
  return { id }
}
