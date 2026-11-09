/**
 * @file lib/launchpad/comments.js
 * @description Comments under a coin's page. Authors are chat_users rows, so one wallet sign-in
 * (lib/chatSession.js, shared with Hup's chat) serves the chat and comments alike. A comment is a top-level line or a reply
 * to one; replies nest one level, as most trading pages keep them. Server-only.
 */

import { launchpadDb as pool } from '@/lib/launchpad/schema'

export const COMMENT_MAX_CHARS = 1000
export const PAGE_SIZE = 20
const REPLIES_SHOWN = 50
const RATE_WINDOW_S = 60
const RATE_LIMIT = 6

const shape = (row) => ({
  id: Number(row.id),
  author: row.author,
  parentId: row.parent_id ? Number(row.parent_id) : null,
  body: row.body,
  createdAt: row.created_at,
})

/**
 * A page of a coin's top-level comments, newest first, each with its replies oldest first.
 * @param {string} token
 * @param {{before?: number}} [options] the id to page back from
 */
export async function listComments(token, { before = 0 } = {}) {
  const [top] = await pool.query(
    `SELECT c.id, c.parent_id, c.body, c.created_at, u.wallet AS author
       FROM launchpad_comments c JOIN chat_users u ON u.id = c.author_id
      WHERE c.token = ? AND c.parent_id IS NULL AND c.deleted_at IS NULL ${before > 0 ? 'AND c.id < ?' : ''}
      ORDER BY c.id DESC LIMIT ${PAGE_SIZE + 1}`,
    before > 0 ? [token, before] : [token],
  )
  const page = top.slice(0, PAGE_SIZE).map(shape)
  const ids = page.map((comment) => comment.id)
  const replies = ids.length
    ? (
        await pool.query(
          `SELECT c.id, c.parent_id, c.body, c.created_at, u.wallet AS author
             FROM launchpad_comments c JOIN chat_users u ON u.id = c.author_id
            WHERE c.parent_id IN (?) AND c.deleted_at IS NULL ORDER BY c.id ASC LIMIT ${ids.length * REPLIES_SHOWN}`,
          [ids],
        )
      )[0].map(shape)
    : []
  for (const comment of page) comment.replies = replies.filter((reply) => reply.parentId === comment.id)

  const [[count]] = await pool.query('SELECT COUNT(*) AS n FROM launchpad_comments WHERE token = ? AND deleted_at IS NULL', [token])
  return { comments: page, hasMore: top.length > PAGE_SIZE, total: Number(count.n) }
}

/** Adds a comment or a reply for a signed-in author; checks length, rate and the parent. */
export async function addComment(token, authorId, { body, parentId = null }) {
  const text = typeof body === 'string' ? body.trim() : ''
  if (!text) return { error: 'Write something first', status: 400 }
  if (text.length > COMMENT_MAX_CHARS) return { error: `Comments are capped at ${COMMENT_MAX_CHARS} characters`, status: 400 }

  let parent = null
  if (parentId != null) {
    const id = Number(parentId)
    const [[row]] = Number.isInteger(id) && id > 0
      ? await pool.query('SELECT id, parent_id FROM launchpad_comments WHERE id = ? AND token = ? AND deleted_at IS NULL LIMIT 1', [id, token])
      : [[null]]
    if (!row) return { error: 'That comment is gone', status: 400 }
    // A reply to a reply joins the thread it belongs to, so threads stay one level deep
    parent = row.parent_id ? Number(row.parent_id) : Number(row.id)
  }

  const [[recent]] = await pool.query('SELECT COUNT(*) AS n FROM launchpad_comments WHERE author_id = ? AND created_at > NOW(3) - INTERVAL ? SECOND', [
    authorId,
    RATE_WINDOW_S,
  ])
  if (Number(recent.n) >= RATE_LIMIT) return { error: 'Slow down a little', status: 429 }

  const [result] = await pool.query('INSERT INTO launchpad_comments (token, author_id, parent_id, body) VALUES (?, ?, ?, ?)', [token, authorId, parent, text])
  const [[row]] = await pool.query(
    'SELECT c.id, c.parent_id, c.body, c.created_at, u.wallet AS author FROM launchpad_comments c JOIN chat_users u ON u.id = c.author_id WHERE c.id = ?',
    [result.insertId],
  )
  return { comment: { ...shape(row), replies: [] } }
}

/** Takes back the author's own comment; its replies go with it from view. */
export async function deleteComment(token, authorId, commentId) {
  const id = Number(commentId)
  if (!Number.isInteger(id) || id <= 0) return { error: 'A comment id is required', status: 400 }
  const [result] = await pool.query('UPDATE launchpad_comments SET deleted_at = NOW(3) WHERE id = ? AND token = ? AND author_id = ? AND deleted_at IS NULL', [
    id,
    token,
    authorId,
  ])
  if (!result.affectedRows) return { error: 'You can only delete your own comments', status: 403 }
  await pool.query('UPDATE launchpad_comments SET deleted_at = NOW(3) WHERE parent_id = ? AND deleted_at IS NULL', [id])
  return { id }
}
