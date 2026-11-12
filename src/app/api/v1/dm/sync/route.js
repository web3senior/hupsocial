/**
 * @file app/api/v1/dm/sync/route.js
 * @description What changed in a set of conversations. One POST serves both readers:
 *   live    { topics, after, since }           rows newer than a cursor, plus what was edited or
 *                                              deleted since the last answer
 *   heads   { heads: [{topic, after, not}] }   each conversation's newest row and how many rows
 *                                              are newer than where its reader stopped
 * A POST because a wallet's topics do not fit in a query string. Unsigned: the rows are pointers
 * to ciphertext, and knowing a topic is the only thing that makes them findable.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { DM_TOPICS_MAX, KEY_ADDRESS_PATTERN } from '@/lib/dm/dmSignature'
import { DM_ROW, NO_STORE, dmError, dmUnavailable, positiveId, serializeDmRow, topicFrom, topicsFrom } from '@/lib/dm/dmServer'

export const runtime = 'nodejs'

const LIVE_LIMIT = 200
const UNREAD_CAP = 99
const NOBODY = '0x0000000000000000000000000000000000000001'

async function readHeads(raw) {
  const heads = (Array.isArray(raw) ? raw : []).slice(0, DM_TOPICS_MAX).map((entry) => ({
    topic: topicFrom(entry?.topic),
    after: positiveId(entry?.after),
    // The reader's own sender key in that conversation: its lines are never unread to it
    not: typeof entry?.not === 'string' && KEY_ADDRESS_PATTERN.test(entry.not.toLowerCase()) ? entry.not.toLowerCase() : NOBODY,
  }))
  if (!heads.length || heads.some((head) => !head.topic)) return null

  const topics = [...new Set(heads.map((head) => head.topic))]
  const [latest] = await pool.query(
    `SELECT ${DM_ROW} FROM dm_messages
      WHERE id IN (SELECT MAX(id) FROM dm_messages WHERE topic IN (?) AND deleted_at IS NULL GROUP BY topic)`,
    [topics]
  )
  const lastByTopic = new Map(latest.map((row) => [row.topic, serializeDmRow(row)]))

  // Only a conversation with something newer than its cursor is counted at all
  const stale = heads.filter((head) => (lastByTopic.get(head.topic)?.id ?? 0) > head.after)
  const unread = new Map()
  if (stale.length) {
    const [counts] = await pool.query(
      `SELECT topic, COUNT(*) AS n FROM dm_messages
        WHERE deleted_at IS NULL AND (${stale.map(() => '(topic = ? AND id > ? AND sender_key <> ?)').join(' OR ')})
        GROUP BY topic`,
      stale.flatMap((head) => [head.topic, head.after, head.not])
    )
    for (const row of counts) unread.set(row.topic, Math.min(Number(row.n), UNREAD_CAP))
  }

  return heads.map((head) => ({ topic: head.topic, last: lastByTopic.get(head.topic) ?? null, unread: unread.get(head.topic) ?? 0 }))
}

export async function POST(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable

    const body = await request.json().catch(() => ({}))

    if (body?.heads) {
      const heads = await readHeads(body.heads)
      if (!heads) return dmError('Name the conversations to read', 400)
      return NextResponse.json({ success: true, heads }, { headers: NO_STORE })
    }

    const topics = topicsFrom(body?.topics)
    if (!topics) return dmError('Name the conversations to read', 400)
    const after = positiveId(body?.after)

    const [rows] = await pool.query(`SELECT ${DM_ROW} FROM dm_messages WHERE topic IN (?) AND deleted_at IS NULL AND id > ? ORDER BY id ASC LIMIT ${LIVE_LIMIT}`, [
      topics,
      after,
    ])

    let removed = []
    let edited = []
    const since = body?.since ? new Date(body.since) : null
    if (since && !Number.isNaN(since.getTime())) {
      const [gone] = await pool.query('SELECT id FROM dm_messages WHERE topic IN (?) AND deleted_at > ? LIMIT 200', [topics, since])
      removed = gone.map((row) => Number(row.id))
      const [changed] = await pool.query(`SELECT ${DM_ROW} FROM dm_messages WHERE topic IN (?) AND deleted_at IS NULL AND edited_at > ? ORDER BY id ASC LIMIT 200`, [
        topics,
        since,
      ])
      edited = changed.map(serializeDmRow)
    }

    return NextResponse.json(
      { success: true, messages: rows.map(serializeDmRow), hasMore: rows.length === LIVE_LIMIT, removed, edited, serverTime: new Date().toISOString() },
      { headers: NO_STORE }
    )
  } catch (error) {
    console.error('[DM_SYNC_ERROR]:', error)
    return dmError('Could not check for new messages', 500)
  }
}
