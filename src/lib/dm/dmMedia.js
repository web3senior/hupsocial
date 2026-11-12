/**
 * @file lib/dm/dmMedia.js
 * @description Sealed attachments in Hup's own object storage (the hosted bucket posts can use,
 * lib/postStorageServer.js), server side. Never IPFS: an object here is gone when it is deleted,
 * and it is only reachable by a name that travels inside a sealed message.
 *
 * The bytes come through the app rather than straight from the browser to the bucket: the bucket
 * answers no CORS preflight, so a browser cannot upload to it directly. They are sealed before
 * they leave the browser, so passing through here shows the server nothing.
 */

import { randomUUID } from 'node:crypto'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import pool from '@/lib/db'
import { HOSTED_PATH } from '@/lib/postStorage'
import { deleteStorageAsset, hostedClient, registerStorageAsset, storageOrigin } from '@/lib/postStorageServer'
import { DM_MEDIA_KEY_PATTERN } from '@/lib/dm/dmSignature'

const MEDIA_PER_MESSAGE_MAX = 8
const MEDIA_CONTENT_TYPE = 'application/octet-stream'

const mediaUri = (key) => `${storageOrigin()}${HOSTED_PATH}${key}`

/**
 * Stores one sealed attachment under a fresh name.
 * @param {string} uploaderKey The conversation key the upload was signed by.
 * @param {Buffer} bytes Already sealed.
 * @returns {Promise<string>} The object's name, which the message carries inside its envelope.
 */
export async function storeMedia(uploaderKey, bytes) {
  const key = `${randomUUID()}.bin`
  await hostedClient().send(
    new PutObjectCommand({ Bucket: process.env.HUP_STORAGE_BUCKET, Key: key, Body: bytes, ContentType: MEDIA_CONTENT_TYPE, CacheControl: 'no-store' })
  )
  // Registered so the delete below can find it, and the read route refuses it afterwards
  await registerStorageAsset(mediaUri(key), 'hosted', key)
  await pool.execute('INSERT INTO dm_media (object_key, uploader_key, size) VALUES (?, ?, ?)', [key, uploaderKey, bytes.length])
  return key
}

/**
 * Deletes attachments one sender uploaded. Names it did not upload are skipped, so a delete can
 * never reach another conversation's files. Best effort: the message is already gone, and an
 * object that outlives it is sealed bytes nobody is pointed at any more.
 * @param {unknown[]} keys What the sender says its message carried.
 * @param {string} uploaderKey
 */
export async function removeOwnMedia(keys, uploaderKey) {
  const wanted = [...new Set(keys.filter((key) => typeof key === 'string' && DM_MEDIA_KEY_PATTERN.test(key)))].slice(0, MEDIA_PER_MESSAGE_MAX)
  if (!wanted.length) return
  try {
    const [rows] = await pool.query('SELECT object_key FROM dm_media WHERE object_key IN (?) AND uploader_key = ?', [wanted, uploaderKey])
    for (const { object_key: key } of rows) {
      await deleteStorageAsset(mediaUri(key))
      await pool.execute('DELETE FROM dm_media WHERE object_key = ?', [key])
    }
  } catch (error) {
    console.error('[DM_MEDIA_REMOVE_ERROR]:', error.message)
  }
}
