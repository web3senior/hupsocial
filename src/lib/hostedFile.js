/**
 * @file lib/hostedFile.js
 * @description Answers a request with a file out of Hup's own storage, whole or in the part a player
 * asks for. Server-only.
 */

import { GetObjectCommand } from '@aws-sdk/client-s3'
import { NextResponse } from 'next/server'
import { HOSTED_PATH } from '@/lib/postStorage'
import { hostedClient, isStorageDeleted, storageOrigin } from '@/lib/postStorageServer'

const KEY = /^[0-9a-f-]{36}(\.[a-z0-9]{1,8})?$/

/**
 * @param {Request} request
 * @param {string} key The file's name in the storage.
 * @param {string} [cacheControl] A post can be deleted at any moment, so files are not kept unless the
 *   caller says for how long.
 */
export async function serveHostedFile(request, key, cacheControl = 'no-store') {
  const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  if (!KEY.test(key)) return new NextResponse(null, { status: 404, headers })
  try {
    if (await isStorageDeleted(`${storageOrigin()}${HOSTED_PATH}${key}`)) return new NextResponse(null, { status: 410, headers })
    const range = request.headers.get('range')
    const object = await hostedClient().send(new GetObjectCommand({
      Bucket: process.env.HUP_STORAGE_BUCKET, Key: key, ...(range ? { Range: range } : {}),
    }))
    // Never serve author-controlled HTML/SVG as an executable same-origin document.
    const safeType = /^(application\/json|image\/(jpeg|png|webp|gif|avif)|video\/[\w.+-]+|audio\/[\w.+-]+)(;|$)/i.test(object.ContentType || '')
    headers['Cache-Control'] = cacheControl
    headers['Content-Type'] = safeType ? object.ContentType : 'application/octet-stream'
    headers['Content-Security-Policy'] = "default-src 'none'; sandbox"
    headers['Accept-Ranges'] = 'bytes'
    // Lets a browser that keeps the file put the parts it has together
    if (cacheControl !== 'no-store' && object.ETag) headers.ETag = object.ETag
    if (object.ContentLength != null) headers['Content-Length'] = String(object.ContentLength)
    if (object.ContentRange) headers['Content-Range'] = object.ContentRange
    return new NextResponse(object.Body.transformToWebStream(), { status: object.ContentRange ? 206 : 200, headers })
  } catch (error) {
    const status = error?.$metadata?.httpStatusCode
    return new NextResponse(null, { status: [404, 416].includes(status) ? status : 502, headers })
  }
}
