/**
 * @file lib/dm/dmApi.js
 * @description Browser side of private messages: the fetchers, and the signature each write
 * carries. A write is signed by a key derived for one conversation (or for the contacts list),
 * never by the wallet, and no request here sends a chat token or a cookie: the server is given
 * nothing that says which wallet is asking.
 */

import { ethers } from 'ethers'
import { HOSTED_PATH } from '@/lib/postStorage'
import { dmActionMessage } from '@/lib/dm/dmSignature'

class DmApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.status = status
    this.data = data
  }
}

const call = async (path, init = {}) => {
  const response = await fetch(path, {
    ...init,
    // No cookie rides along, so a messages request cannot be tied to a signed-in browser
    credentials: 'omit',
    headers: { ...(init.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...(init.headers || {}) },
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new DmApiError(data?.error || 'Messages request failed', response.status, data)
  return data
}

const sign = (privKeyHex, action, fields) => {
  const wallet = new ethers.Wallet(privKeyHex)
  const issuedAt = Date.now()
  return { signer: wallet.address.toLowerCase(), issuedAt, signature: wallet.signMessageSync(dmActionMessage(action, fields, issuedAt)) }
}

const sha256Hex = async (bytes) => ethers.hexlify(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).slice(2)

// --- Key directory ---

/** @returns {Promise<Map<string, object>>} wallet (lowercase) → its published key record */
export const fetchDmKeys = async (addresses) => {
  const wanted = [...new Set(addresses.map((address) => String(address).toLowerCase()))]
  const found = new Map()
  for (let start = 0; start < wanted.length; start += 50) {
    const data = await call(`/api/v1/dm/keys?${new URLSearchParams({ addresses: wanted.slice(start, start + 50).join(',') })}`)
    for (const record of data.keys) found.set(record.address, record)
  }
  return found
}

export const fetchDmKey = async (address) => (await fetchDmKeys([address])).get(String(address).toLowerCase()) ?? null

export const publishDmKey = (record) => call('/api/v1/dm/keys', { method: 'PUT', body: JSON.stringify(record) })

// --- Sealed attachments ---

const abortError = () => new DOMException('Upload cancelled', 'AbortError')

/**
 * Puts one sealed attachment in Hup's object storage, through the app (the bucket takes no
 * uploads from a browser), signed by the conversation's sender key over the bytes' SHA-256.
 * Sent with XMLHttpRequest because fetch() cannot report upload progress, and a video is the one
 * upload here worth a progress bar.
 * @param {string} senderPrivHex
 * @param {Uint8Array} bytes Already sealed.
 * @param {{signal?: AbortSignal, onProgress?: (fraction: number) => void}} [options]
 * @returns {Promise<string>} The object's name, which the message carries inside its envelope.
 */
export const uploadDmMedia = async (senderPrivHex, bytes, { signal, onProgress } = {}) => {
  const { signer, issuedAt, signature } = sign(senderPrivHex, 'media', [await sha256Hex(bytes)])
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError())
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/v1/dm/media')
    xhr.withCredentials = false
    xhr.setRequestHeader('Content-Type', 'application/octet-stream')
    xhr.setRequestHeader('x-dm-key', signer)
    xhr.setRequestHeader('x-dm-issued', String(issuedAt))
    xhr.setRequestHeader('x-dm-signature', signature)
    xhr.upload.onprogress = (event) => event.lengthComputable && event.total > 0 && onProgress?.(event.loaded / event.total)
    xhr.onload = () => {
      let data = {}
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        // A proxy's error page: the status is all there is to go on
      }
      if (xhr.status >= 200 && xhr.status < 300 && data?.key) resolve(data.key)
      else reject(new DmApiError(data?.error || `The attachment could not be stored (${xhr.status})`, xhr.status))
    }
    xhr.onerror = () => reject(new DmApiError('The attachment could not be uploaded. Check your connection and try again', 0))
    xhr.onabort = () => reject(abortError())
    signal?.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(bytes)
  })
}

/** The sealed bytes of an attachment, by the name its message carries. */
export const fetchDmMedia = async (key) => {
  const response = await fetch(`${HOSTED_PATH}${encodeURIComponent(key)}`, { credentials: 'omit' })
  if (!response.ok) throw new DmApiError(response.status === 410 ? 'That attachment was deleted' : 'That attachment could not be fetched', response.status)
  return new Uint8Array(await response.arrayBuffer())
}

// --- Messages ---

const signedBody = (privKeyHex, action, fields, extra) => {
  const { signer, issuedAt, signature } = sign(privKeyHex, action, fields)
  return JSON.stringify({ ...extra, senderKey: signer, issuedAt, signature })
}

/* The envelope is stored as the exact string that was signed for, so its digest is taken of that string */
const sealedText = async (envelope) => {
  const text = JSON.stringify(envelope)
  return { text, digest: await sha256Hex(ethers.toUtf8Bytes(text)) }
}

/** @param {{topic: string, envelope: {v: number, iv: string, ciphertext: string}}} message */
export const sendDmMessage = async (senderPrivHex, { topic, envelope }) => {
  const { text, digest } = await sealedText(envelope)
  return call('/api/v1/dm/messages', { method: 'POST', body: signedBody(senderPrivHex, 'send', [topic, digest], { topic, envelope: text }) })
}

export const editDmMessage = async (senderPrivHex, { id, envelope }) => {
  const { text, digest } = await sealedText(envelope)
  return call('/api/v1/dm/messages', { method: 'PATCH', body: signedBody(senderPrivHex, 'edit', [id, digest], { id, envelope: text }) })
}

/** `media` names the attachments described inside the message, so their objects go with it. */
export const deleteDmMessage = (senderPrivHex, { id, media = [] }) =>
  call('/api/v1/dm/messages', { method: 'DELETE', body: signedBody(senderPrivHex, 'delete', [id], { id, media }) })

export const fetchDmPage = ({ topics, before = 0 }) => {
  const params = new URLSearchParams({ topics: topics.join(',') })
  if (before) params.set('before', String(before))
  return call(`/api/v1/dm/messages?${params}`)
}

export const syncDm = ({ topics, after = 0, since = null }) => call('/api/v1/dm/sync', { method: 'POST', body: JSON.stringify({ topics, after, since }) })

/** @param {Array<{topic: string, after: number, not: string}>} heads */
export const fetchDmHeads = async (heads) => {
  const out = []
  for (let start = 0; start < heads.length; start += 100) {
    const data = await call('/api/v1/dm/sync', { method: 'POST', body: JSON.stringify({ heads: heads.slice(start, start + 100) }) })
    out.push(...data.heads)
  }
  return out
}

// --- Contacts list ---

export const fetchDmVault = (owner) => call(`/api/v1/dm/vault?${new URLSearchParams({ owner })}`)

export const saveDmVault = async (contactsPrivHex, { ciphertext, version }) => {
  const { signer, issuedAt, signature } = sign(contactsPrivHex, 'vault', [version, await sha256Hex(ethers.toUtf8Bytes(ciphertext))])
  return call('/api/v1/dm/vault', { method: 'PUT', body: JSON.stringify({ owner: signer, ciphertext, version, issuedAt, signature }) })
}

// --- Requests ---

export const fetchDmRequests = (recipient, after = 0) => call(`/api/v1/dm/requests?${new URLSearchParams({ recipient, after })}`)

export const announceDmRequest = (recipient, payload) => call('/api/v1/dm/requests', { method: 'POST', body: JSON.stringify({ recipient, payload }) })

export const isDmConflict = (error) => error?.status === 409
