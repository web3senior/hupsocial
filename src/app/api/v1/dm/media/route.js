/**
 * @file app/api/v1/dm/media/route.js
 * @description Stores one sealed attachment in Hup's object storage. The body is the sealed bytes,
 * opaque to the server; the request is signed by the conversation's sender key over their SHA-256,
 * and that key is recorded beside the object so only it can later have the object deleted. The
 * attachment is read back through /api/post-storage/files/<name>.
 */

import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { hostedStorageConfigured } from '@/lib/postStorageServer'
import { storeMedia } from '@/lib/dm/dmMedia'
import { DM_ATTACHMENT_MAX_BYTES, DM_SEAL_OVERHEAD_BYTES } from '@/lib/dm/dmSignature'
import { NO_STORE, dmError, dmOverLimit, dmUnavailable, verifyDmAction } from '@/lib/dm/dmServer'

export const runtime = 'nodejs'
// A 25 MB video on a slow phone connection, then the write to storage
export const maxDuration = 120

const MAX_BYTES = DM_ATTACHMENT_MAX_BYTES + DM_SEAL_OVERHEAD_BYTES

export async function POST(request) {
  try {
    const unavailable = await dmUnavailable()
    if (unavailable) return unavailable
    if (!hostedStorageConfigured()) return dmError('Attachments are not set up on this server yet', 503)

    // Refused before the body is read, when the client says how much is coming
    const declared = Number(request.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > MAX_BYTES) return dmError('That is too large to send', 413)

    const bytes = Buffer.from(await request.arrayBuffer())
    if (bytes.length <= DM_SEAL_OVERHEAD_BYTES) return dmError('Nothing to upload', 400)
    if (bytes.length > MAX_BYTES) return dmError('That is too large to send', 413)

    const key = verifyDmAction({
      action: 'media',
      fields: [createHash('sha256').update(bytes).digest('hex')],
      issuedAt: request.headers.get('x-dm-issued'),
      signature: request.headers.get('x-dm-signature'),
      signer: request.headers.get('x-dm-key'),
    })
    if (!key) return dmError('The upload is not signed by a conversation key', 401)
    const limited = dmOverLimit('media', request, key)
    if (limited) return limited

    const name = await storeMedia(key, bytes)
    return NextResponse.json({ success: true, key: name }, { status: 201, headers: NO_STORE })
  } catch (error) {
    console.error('[DM_MEDIA_ERROR]:', error)
    return dmError('Could not store the attachment', 500)
  }
}
