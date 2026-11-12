/**
 * @file app/api/v1/dm/requests/route.js
 * @description "Someone wrote to you." A sender files a blob under the recipient's wallet that
 * only the recipient can open, naming who they are; the recipient then knows which conversation
 * to look in. Unsigned both ways: the blob says nothing to anyone else, and a false one is
 * discarded by the recipient when the conversation it points at turns out to be empty.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { DM_REQUEST_MAX_CHARS } from '@/lib/dm/dmSignature'
import { NO_STORE, dmError, dmOverLimit, dmUnavailable, positiveId } from '@/lib/dm/dmServer'

export const runtime = 'nodejs'

const READ_LIMIT = 200
// A wallet's oldest requests give way once it holds this many
const KEPT_PER_RECIPIENT = 500

export async function GET(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable

    const { searchParams } = new URL(request.url)
    const recipient = normalizeAddress(searchParams.get('recipient'))
    if (!isEvmAddress(recipient)) return dmError('recipient is required', 400)

    const [rows] = await pool.execute(`SELECT id, payload FROM dm_requests WHERE recipient = ? AND id > ? ORDER BY id DESC LIMIT ${READ_LIMIT}`, [
      recipient,
      positiveId(searchParams.get('after')),
    ])
    return NextResponse.json({ success: true, requests: rows.reverse().map((row) => ({ id: Number(row.id), payload: row.payload })) }, { headers: NO_STORE })
  } catch (error) {
    console.error('[DM_REQUESTS_GET_ERROR]:', error)
    return dmError('Could not load message requests', 500)
  }
}

export async function POST(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable
    const limited = dmOverLimit('request', request)
    if (limited) return limited

    const body = await request.json().catch(() => ({}))
    const recipient = normalizeAddress(body?.recipient)
    const payload = typeof body?.payload === 'string' ? body.payload.toLowerCase() : ''
    if (!isEvmAddress(recipient) || payload.length > DM_REQUEST_MAX_CHARS || !/^0x(?:[0-9a-f]{2}){48,128}$/.test(payload)) {
      return dmError('recipient and payload are required', 400)
    }
    // Only a wallet that reads messages can be written to
    const [[known]] = await pool.execute('SELECT 1 FROM dm_keys WHERE wallet = ? LIMIT 1', [recipient])
    if (!known) return dmError('That wallet has not set up messages', 404)

    await pool.execute('INSERT INTO dm_requests (recipient, payload) VALUES (?, ?)', [recipient, payload])
    const [[cutoff]] = await pool.execute(`SELECT id FROM dm_requests WHERE recipient = ? ORDER BY id DESC LIMIT 1 OFFSET ${KEPT_PER_RECIPIENT}`, [recipient])
    if (cutoff) await pool.execute('DELETE FROM dm_requests WHERE recipient = ? AND id <= ?', [recipient, cutoff.id])

    return NextResponse.json({ success: true }, { status: 201, headers: NO_STORE })
  } catch (error) {
    console.error('[DM_REQUESTS_POST_ERROR]:', error)
    return dmError('Could not send the request', 500)
  }
}
