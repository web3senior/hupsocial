/**
 * @file app/api/v1/dm/messages/route.js
 * @description Private messages as the server holds them: a sealed envelope per row, under a
 * topic and a per-conversation sender key. GET pages a set of conversations backwards, for anyone
 * who knows their topics; POST, PATCH and DELETE are signed by the conversation's own sender key
 * and never by a wallet.
 */

import { NextResponse } from 'next/server'
import pool from '@/lib/db'
import { DM_PAGE_LIMIT } from '@/lib/dm/dmSignature'
import { removeOwnMedia } from '@/lib/dm/dmMedia'
import { DM_ROW, NO_STORE, dmError, dmOverLimit, dmUnavailable, envelopeFrom, positiveId, serializeDmRow, topicFrom, topicsFrom, verifyDmAction } from '@/lib/dm/dmServer'

export const runtime = 'nodejs'
export const maxDuration = 60

// What a deleted row's sender reads as: the key that wrote it is not kept
const NO_SENDER = '0x0000000000000000000000000000000000000000'

export async function GET(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable

    const { searchParams } = new URL(request.url)
    const topics = topicsFrom(searchParams.get('topics'))
    if (!topics) return dmError('Name the conversations to read', 400)
    const before = positiveId(searchParams.get('before'))

    const [rows] = await pool.query(
      `SELECT ${DM_ROW} FROM dm_messages WHERE topic IN (?) AND deleted_at IS NULL ${before ? 'AND id < ?' : ''}
        ORDER BY id DESC LIMIT ${DM_PAGE_LIMIT}`,
      before ? [topics, before] : [topics]
    )
    return NextResponse.json(
      { success: true, messages: rows.reverse().map(serializeDmRow), hasMore: rows.length === DM_PAGE_LIMIT, serverTime: new Date().toISOString() },
      { headers: NO_STORE }
    )
  } catch (error) {
    console.error('[DM_MESSAGES_GET_ERROR]:', error)
    return dmError('Could not load the conversation', 500)
  }
}

export async function POST(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable

    const body = await request.json().catch(() => ({}))
    const topic = topicFrom(body?.topic)
    const envelope = envelopeFrom(body?.envelope)
    if (!topic) return dmError('topic is required', 400)
    if (!envelope) return dmError('That message is too long or is not a sealed envelope', 400)

    const senderKey = verifyDmAction({ action: 'send', fields: [topic, envelope.digest], issuedAt: body?.issuedAt, signature: body?.signature, signer: body?.senderKey })
    if (!senderKey) return dmError('The message is not signed by a conversation key', 401)
    const limited = dmOverLimit('send', request, senderKey)
    if (limited) return limited

    // The same envelope in the same conversation is one message, however often it is posted
    await pool.execute('INSERT IGNORE INTO dm_messages (topic, sender_key, digest, envelope, size) VALUES (?, ?, ?, ?, ?)', [
      topic,
      senderKey,
      envelope.digest,
      envelope.text,
      envelope.text.length,
    ])
    const [[row]] = await pool.execute(`SELECT ${DM_ROW} FROM dm_messages WHERE topic = ? AND digest = ? AND sender_key = ? AND deleted_at IS NULL LIMIT 1`, [
      topic,
      envelope.digest,
      senderKey,
    ])
    if (!row) return dmError('That message was already sent by someone else', 409)

    return NextResponse.json({ success: true, message: serializeDmRow(row) }, { status: 201, headers: NO_STORE })
  } catch (error) {
    console.error('[DM_MESSAGES_POST_ERROR]:', error)
    return dmError('Failed to send the message', 500)
  }
}

export async function PATCH(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable

    const body = await request.json().catch(() => ({}))
    const id = positiveId(body?.id)
    const envelope = envelopeFrom(body?.envelope)
    if (!id) return dmError('id is required', 400)
    if (!envelope) return dmError('That message is too long or is not a sealed envelope', 400)

    const senderKey = verifyDmAction({ action: 'edit', fields: [id, envelope.digest], issuedAt: body?.issuedAt, signature: body?.signature, signer: body?.senderKey })
    if (!senderKey) return dmError('The edit is not signed by a conversation key', 401)
    const limited = dmOverLimit('change', request, senderKey)
    if (limited) return limited

    const [result] = await pool.execute(
      'UPDATE dm_messages SET digest = ?, envelope = ?, size = ?, edited_at = NOW(3) WHERE id = ? AND sender_key = ? AND deleted_at IS NULL',
      [envelope.digest, envelope.text, envelope.text.length, id, senderKey]
    )
    if (!result.affectedRows) return dmError('That message is not yours to edit', 404)

    const [[row]] = await pool.execute(`SELECT ${DM_ROW} FROM dm_messages WHERE id = ? LIMIT 1`, [id])
    return NextResponse.json({ success: true, message: serializeDmRow(row) }, { headers: NO_STORE })
  } catch (error) {
    console.error('[DM_MESSAGES_PATCH_ERROR]:', error)
    return dmError('Failed to edit the message', 500)
  }
}

export async function DELETE(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable

    const body = await request.json().catch(() => ({}))
    const id = positiveId(body?.id)
    if (!id) return dmError('id is required', 400)

    const senderKey = verifyDmAction({ action: 'delete', fields: [id], issuedAt: body?.issuedAt, signature: body?.signature, signer: body?.senderKey })
    if (!senderKey) return dmError('The delete is not signed by a conversation key', 401)
    const limited = dmOverLimit('change', request, senderKey)
    if (limited) return limited

    // The row stays so open conversations learn it is gone; who wrote it and what it said do not
    const [result] = await pool.execute(
      "UPDATE dm_messages SET deleted_at = NOW(3), sender_key = ?, digest = CONCAT('deleted-', id), envelope = '', size = 0 WHERE id = ? AND sender_key = ? AND deleted_at IS NULL",
      [NO_SENDER, id, senderKey]
    )
    if (!result.affectedRows) return dmError('That message is not yours to delete', 404)

    // The sender names its attachments: they are described inside the envelope, where the server cannot read
    await removeOwnMedia(Array.isArray(body?.media) ? body.media : [], senderKey)

    return NextResponse.json({ success: true, id }, { headers: NO_STORE })
  } catch (error) {
    console.error('[DM_MESSAGES_DELETE_ERROR]:', error)
    return dmError('Failed to delete the message', 500)
  }
}
