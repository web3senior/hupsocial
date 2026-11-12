/**
 * @file lib/launchpad/imageImport.js
 * @description A coin picture an agent names by link, brought onto Hup's own IPFS pin. Server only.
 *
 * A launch may only point at Hup's gateway (lib/launchpad/images.js isOwnImageUrl), and an agent
 * has no file to upload: it has a link its owner gave it, to a picture on the web or on IPFS. The
 * bytes are fetched here, held to what the launchpad's own upload route takes (PNG, JPEG, WebP or
 * GIF under 5 MB, decided by the bytes themselves, never by a header), pinned, and checked by the
 * same image moderation chat pictures pass. What comes back is a gateway URL a launch may carry.
 */

import { isIP } from 'node:net'
import { unpinFromFilebase } from '@/lib/filebase'
import { moderateImages } from '@/lib/moderation'
import { ipfsUrl, isOwnImageUrl, MAX_IMAGE_BYTES, uploadFileToIPFS, uploadsEnabled } from '@/lib/launchpad/images'

const FETCH_TIMEOUT_MS = 15_000
const CID = /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{58,100})$/

/** What the bytes are, read from their first few: the only answer that cannot be spoofed by a header. */
function sniffImage(bytes) {
  const starts = (...values) => values.every((value, index) => bytes[index] === value)
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return { type: 'image/png', extension: 'png' }
  if (starts(0xff, 0xd8, 0xff)) return { type: 'image/jpeg', extension: 'jpg' }
  if (starts(0x47, 0x49, 0x46, 0x38)) return { type: 'image/gif', extension: 'gif' }
  if (starts(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return { type: 'image/webp', extension: 'webp' }
  return null
}

/**
 * Where to read a link from. An IPFS link, in any of the shapes people paste, is read from Hup's
 * gateway; a web link must be https to a named host, so a link cannot reach into the server's own
 * network.
 * @returns {{url: string}|{error: string}}
 */
function sourceOf(link) {
  const text = String(link ?? '').trim()
  if (!text) return { error: 'No picture link was given' }

  const ipfs = /^ipfs:\/\/(?:ipfs\/)?([^/?#]+)/i.exec(text)?.[1] ?? /\/ipfs\/([^/?#]+)/i.exec(text)?.[1] ?? (CID.test(text) ? text : null)
  if (ipfs) return CID.test(ipfs) ? { url: ipfsUrl(ipfs) } : { error: 'That IPFS link does not name a file' }

  let url
  try {
    url = new URL(text)
  } catch {
    return { error: 'The picture must be a web link (https://…) or an IPFS link' }
  }
  if (url.protocol !== 'https:') return { error: 'A picture link must start with https://' }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (isIP(host) || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.')) {
    return { error: 'That picture link points at an address Hup does not fetch from' }
  }
  return { url: url.href }
}

/** Reads at most MAX_IMAGE_BYTES, refusing as soon as the body runs past it. */
async function readCapped(url) {
  const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { Accept: 'image/*' } })
  if (!response.ok) return { error: `The picture could not be fetched (${response.status})` }
  // A redirect could still land somewhere a link may not name directly
  if (!response.url.startsWith('https://')) return { error: 'The picture link redirected somewhere Hup does not fetch from' }
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) return { error: 'The picture must be under 5 MB' }

  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > MAX_IMAGE_BYTES) {
      await reader.cancel().catch(() => {})
      return { error: 'The picture must be under 5 MB' }
    }
    chunks.push(value)
  }
  return { bytes: Buffer.concat(chunks) }
}

/**
 * Brings a picture named by link onto Hup's pin, checked and moderated.
 * @param {string} link A web link, an ipfs:// link, a gateway link or a bare CID.
 * @returns {Promise<{url: string}|{error: string}>} A gateway URL a launch may carry, or why not.
 */
export async function importLaunchImage(link) {
  if (isOwnImageUrl(link)) return { url: link }
  if (!uploadsEnabled()) return { error: 'Coin pictures cannot be added on this server right now' }

  const source = sourceOf(link)
  if (source.error) return source

  let read
  try {
    read = await readCapped(source.url)
  } catch (error) {
    return { error: error?.name === 'TimeoutError' ? 'The picture took too long to fetch' : 'The picture could not be fetched' }
  }
  if (read.error) return read

  const kind = sniffImage(read.bytes)
  if (!kind) return { error: 'That link is not a PNG, JPEG, WebP or GIF picture' }

  const cid = await uploadFileToIPFS(new File([read.bytes], `coin.${kind.extension}`, { type: kind.type }))

  // The coin page shows it to everyone: a picture the moderator refuses is unpinned and not used.
  // Without a verdict (no key, moderator unreachable) it goes through, as chat pictures do
  const verdict = await moderateImages([`ipfs://${cid}`]).catch(() => null)
  if (verdict?.rejected) {
    await unpinFromFilebase(cid).catch(() => {})
    return { error: 'That picture can’t be used on Hup' }
  }
  return { url: ipfsUrl(cid) }
}
