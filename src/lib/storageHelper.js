/**
 * Utility helper to handle decentralized and custom asset routing.
 */
import { gatewayList, gatewayUrl, primaryGateway } from '@/lib/ipfsGateways'

/**
 * Checks if a given string is an IPFS protocol URI.
 * @param {string} src - The asset path or hash string.
 * @returns {boolean}
 */
export const isIPFSHash = (src) => {
  return typeof src === 'string' && src.startsWith('ipfs://')
}

/* Documents in the wild carry `ipfs://ipfs://<cid>` wherever a tool prefixed a URI that already
   had one — ours did — and no gateway resolves that, so every reader below collapses it. */
const IPFS_URI_PREFIX = /^(?:ipfs:\/\/)+/

/**
 * Collapses a repeated `ipfs://` prefix to a single one. Non-IPFS references pass through
 * untouched, so a document's `https://` image is never mistaken for a CID.
 * @param {string} src - A stored reference of any shape.
 * @returns {string} The same reference carrying at most one `ipfs://`.
 */
/* Hup storage hands out plain web URLs, and posts written with it still tag their media
   `storage: 'IPFS'`. Every IPFS resolver passes these through: no gateway can serve one. */
const WEB_URL = /^https?:\/\//i

export const collapseIpfsPrefix =(src) => (typeof src === 'string' ? src.replace(IPFS_URI_PREFIX, 'ipfs://') : src)

/**
 * Puts a freshly pinned CID into the one shape written onchain. Takes a bare CID or an
 * already-prefixed URI and answers with exactly one prefix either way.
 * @param {string} value - A CID or `ipfs://` URI.
 * @returns {string} `ipfs://<cid>`, or the falsy input unchanged.
 */
export const normalizeIpfsUri = (value) => (value ? `ipfs://${String(value).replace(IPFS_URI_PREFIX, '')}` : value)

/**
 * Resolves an IPFS URL to a gateway endpoint.
 * @param {string} ipfsUrl - The IPFS URL containing the hash.
 * @returns {string|null} The gateway endpoint URL, or null if invalid.
 */
export const resolveIPFSUrl = (ipfsUrl) => {
  if (typeof ipfsUrl === 'string' && WEB_URL.test(ipfsUrl)) return ipfsUrl
  if (!ipfsUrl || !isIPFSHash(ipfsUrl)) return null

  /* Strip the protocol prefix to isolate the hash */
  const hash = ipfsUrl.replace(IPFS_URI_PREFIX, '')

  /* Point directly to the leading IPFS gateway */
  return gatewayUrl(hash)
}

/* Video and audio stream straight from a gateway, and the browser drives that with HTTP range
   requests: the first frame needs only the head of the file, a loop or a seek needs a slice from
   the middle. The configured gateway advertises `Accept-Ranges: bytes` and then answers every
   range with the whole file (a 64 KB probe of a 3.6 MB clip downloaded all 3.6 MB), so playback
   waited on the full download and every loop fetched it again. Filebase — where uploads pin —
   honours ranges, and it now leads every gateway list, so the primary streams first; the
   configured gateways follow as <source> fallbacks. */
const STREAM_GATEWAY_URL = process.env.NEXT_PUBLIC_IPFS_STREAM_GATEWAY_URL || primaryGateway()

/**
 * Resolves an IPFS video/audio CID to gateway URLs in the order a player should try them.
 * @param {string} ipfsUrl - The IPFS URL containing the hash.
 * @returns {string[]} Gateway URLs, range-capable first; empty when the input is not IPFS.
 */
export const resolveIPFSStreamUrls = (ipfsUrl) => {
  if (!ipfsUrl || !isIPFSHash(ipfsUrl)) return []

  const hash = ipfsUrl.replace(IPFS_URI_PREFIX, '')
  const gateways = [STREAM_GATEWAY_URL, ...gatewayList()]
    .filter(Boolean)
    /* The stream override is raw env — gatewayList() has already normalized the rest */
    .map((gateway) => gateway.replace(/^http:\/\//, 'https://'))
    .map((gateway) => (gateway.endsWith('/') ? gateway : `${gateway}/`))

  return [...new Set(gateways)].map((gateway) => `${gateway}${hash}`)
}

/**
 * Resolves an IPFS image to the server-side compression proxy (sharp → WebP).
 * Only use for images — video/audio should resolve via resolveIPFSUrl to keep
 * native gateway streaming.
 * @param {string} ipfsUrl - The IPFS URL or raw CID.
 * @param {{ width?: number, quality?: number, still?: boolean, format?: 'webp'|'jpeg' }} [options] - Optional
 * resize width, quality (1-100), still (first-frame-only, skips animated encoding — for thumbnails), and
 * format ('jpeg' for social crawlers that mishandle WebP; defaults to WebP).
 * @returns {string|null} The API proxy endpoint URL, or null if invalid.
 */
export const resolveIPFSImageUrl = (ipfsUrl, options = {}) => {
  if (!ipfsUrl || typeof ipfsUrl !== 'string') return null
  if (WEB_URL.test(ipfsUrl)) return ipfsUrl

  /* Accept both ipfs:// URIs and raw CIDs */
  const hash = ipfsUrl.replace(IPFS_URI_PREFIX, '')
  if (!hash) return null

  const params = new URLSearchParams({ cid: hash })
  if (options.width) params.set('w', String(options.width))
  if (options.quality) params.set('q', String(options.quality))
  if (options.still) params.set('still', '1')
  if (options.format === 'jpeg') params.set('fmt', 'jpeg')

  return `/api/ipfs/file?${params.toString()}`
}

/* What the LUKSO indexer hands back as a profile image `src` — and so what
   fulfillUniversalProfiles writes to users.profileImage. Every UP row carries this shape; the
   `ipfs://` twin lives on the indexer's `url` field, which we don't store. Matching it is how a
   stored reference gets back to a bare CID. */
const UP_CLOUD_IMAGE_PREFIX = 'https://api.universalprofile.cloud/image/'

/* Our own proxy endpoint — which is a shape we RECEIVE as well as one we emit. The profile API
   resolves `profileImage` through resolveStorageImageUrl before serving it, so what reaches a
   component is usually already a proxy URL at that route's chosen width rather than the stored
   reference. Reading the CID back out of one is what lets a 26px slot re-resolve at 26px
   instead of inheriting a 512, and what keeps a direct-gateway retry possible at all. */
const PROXY_IMAGE_PATH = '/api/ipfs/file'

/**
 * Pulls the bare IPFS CID out of every reference shape that reaches us — an `ipfs://` URI, a
 * LUKSO `/image/` CDN URL whose `?method=…&data=…` verification params are no part of the CID,
 * or one of our own already-resolved proxy URLs.
 * @param {string} src - The stored or already-resolved image reference.
 * @returns {string|null} The CID (with any subpath), or null when the shape carries none.
 */
export const extractIPFSCid = (src) => {
  if (!src || typeof src !== 'string') return null
  if (isIPFSHash(src)) return src.replace(IPFS_URI_PREFIX, '') || null
  if (src.startsWith(UP_CLOUD_IMAGE_PREFIX)) return src.slice(UP_CLOUD_IMAGE_PREFIX.length).split('?')[0] || null

  /* Matched by path rather than by full URL so it reads both the relative form the resolver
     emits and the absolute one a serialized payload may carry. URLSearchParams also undoes the
     encoding, which matters for the CIDs that carry a `/0-profile…` subpath. */
  const proxyAt = src.indexOf(`${PROXY_IMAGE_PATH}?`)
  if (proxyAt !== -1) return new URLSearchParams(src.slice(proxyAt + PROXY_IMAGE_PATH.length + 1)).get('cid') || null

  /* Public gateways, in both shapes they come in. Third-party metadata hands these out
     constantly — a Solana token icon arrives as `https://<cid>.ipfs.nftstorage.link`, an NFT's
     as `https://ipfs.io/ipfs/<cid>` — and leaving them alone means loading someone else's
     gateway, which the browser blocks cross-origin (ORB) and which goes dark when that gateway
     does. Recovering the CID lets the caller serve the same bytes from this origin.

     Both markers are unambiguous: a `/ipfs/` path segment, and an `.ipfs.` hostname label. */
  const pathAt = src.indexOf('/ipfs/')
  if (pathAt !== -1) {
    const rest = src.slice(pathAt + 6).split(/[?#]/)[0]
    if (rest) return rest
  }

  const subdomain = src.match(/^https?:\/\/([^./]+)\.ipfs\.[^/]+(\/[^?#]*)?/i)
  if (subdomain) {
    const path = (subdomain[2] ?? '').replace(/^\/+/, '')
    return path ? `${subdomain[1]}/${path}` : subdomain[1]
  }

  return null
}

/**
 * Whether two stored image references name the same file. The CID is the identity wherever
 * there is one — the same picture reaches us as `ipfs://…`, as the LUKSO CDN's `/image/<cid>?…`
 * and as our own proxy URL, and two different files can never share a CID — and the reference
 * itself is the identity where there is none (an Arweave or plain https URL). A side without
 * any reference never matches.
 * @param {string|null|undefined} a - One stored or resolved reference.
 * @param {string|null|undefined} b - The other.
 * @returns {boolean}
 */
export const isSameStoredImage = (a, b) => {
  if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return false
  const cidA = extractIPFSCid(a)
  const cidB = extractIPFSCid(b)
  if (cidA || cidB) return Boolean(cidA) && cidA === cidB
  return a.trim() === b.trim()
}

/**
 * Checks if a given string matches your custom protocol.
 * @param {string} src - The asset path or URI string.
 * @returns {boolean}
 */
export const isCustomProtocol = (src) => {
  return typeof src === 'string' && src.startsWith('custom://')
}

/**
 * Resolves a custom protocol URI to its target endpoint.
 * @param {string} customUrl - The custom:// protocol URI.
 * @returns {string|null} The resolved URL path, or null if invalid.
 */
export const resolveCustomUrl = (customUrl) => {
  if (!customUrl || !isCustomProtocol(customUrl)) return null

  /* Strip the protocol prefix to isolate the reference/ID */
  const cleanPath = customUrl.replace(/^custom:\/\//, '')

  /* Swap this return with whatever endpoint pattern your custom protocol uses */
  return `/api/custom/assets?path=${cleanPath}`
}

/**
 * Universal resolver that automatically detects the asset storage type and resolves it.
 * @param {string} src - The raw input string (IPFS CID, Custom URI, or HTTP URL).
 * @returns {string|null} The fully resolved target URL string.
 */
export const resolveStorageUrl = (src) => {
  if (!src || typeof src !== 'string') return null

  /* Route IPFS Protocol */
  if (isIPFSHash(src)) {
    return resolveIPFSUrl(src)
  }

  /* Route Custom Protocol */
  if (isCustomProtocol(src)) {
    return resolveCustomUrl(src)
  }

  /* Fallback: If it's already a regular web URL (http://, https://) or absolute asset path, return it as-is */
  return src
}

/**
 * Universal resolver for STREAMED assets (video/audio) — the same routing as resolveStorageUrl,
 * except IPFS content comes back as an ordered list of gateways for a player's <source> chain.
 * @param {string} src - The raw input string (IPFS CID, Custom URI, or HTTP URL).
 * @returns {string[]} URLs to try in order; empty when the input can't be resolved.
 */
export const resolveStorageStreamUrls = (src) => {
  if (isIPFSHash(src)) return resolveIPFSStreamUrls(src)
  const url = resolveStorageUrl(src)
  return url ? [url] : []
}

/**
 * Universal resolver for IMAGE assets — routes decentralized storage through the
 * server-side sharp compression proxies (WebP output, optional resize).
 * Only use for images; video/audio must resolve via resolveStorageUrl to keep
 * native gateway streaming.
 * @param {string} src - The raw input string (IPFS CID, Custom URI, or HTTP URL).
 * @param {{ width?: number, quality?: number, still?: boolean, format?: 'webp'|'jpeg' }} [options] - Optional
 * resize width, quality (1-100), still (first-frame-only, skips animated encoding — for thumbnails), and
 * format ('jpeg' for social crawlers that mishandle WebP; defaults to WebP).
 * @returns {string|null} The fully resolved target URL string.
 */
export const resolveStorageImageUrl = (src, options = {}) => {
  if (!src || typeof src !== 'string') return null

  /* Route IPFS images through the compression proxy */
  if (isIPFSHash(src)) {
    return resolveIPFSImageUrl(src, options)
  }

  /* Two shapes land here carrying a CID that is not an `ipfs://` URI, and both need the width
     applied rather than ignored:

     LUKSO's UP-cloud image CDN won't resize — ?width= comes back 404 and the bare path serves
     the full original, so a 26px avatar can pull megabytes (animated GIF profile pictures are
     the worst case) and often hasn't decoded by the time the surface is on screen.

     Our own proxy URLs arrive already resolved at whichever width the producing route picked —
     512 from the profile API — which is just as wrong for a 26px slot, and silently so, since
     the URL looks correct.

     Either way the answer is the same: recover the CID and re-resolve it through the sharp
     proxy at the width the caller actually needs. */
  if (options.width) {
    const cid = extractIPFSCid(src)
    if (cid) return resolveIPFSImageUrl(cid, options)
  }

  /* Everything else (custom protocol, http, asset paths) resolves as before */
  return resolveStorageUrl(src)
}

/* What a layout pixel costs in real ones.
 *
 * A slot is laid out at `size`; the screen paints it with `devicePixelRatio` times as many
 * pixels, so an encode at `size` is upscaled into the box and arrives soft — invisible at 20px,
 * unmissable on the profile header. A constant rather than `devicePixelRatio` because avatars
 * render on the server too: reading a browser-only value there either guesses wrong in the HTML
 * or hydrates to a second URL and pulls every picture twice. 2 is what the screens we run on
 * report, and the proxy resizes `withoutEnlargement`, so asking past the original's own width
 * costs nothing. */
export const AVATAR_PIXEL_DENSITY = 2

/* The only widths a profile picture is ever encoded at.
 *
 * The proxy keys its cache — and the CDN its object — on the exact width, and the app lays
 * avatars out at ten different sizes (20, 24, 26, 30, 32, 36, 38, 44, 48, 64). Every one was its
 * own gateway download, its own sharp encode and its own cold CDN object, so a picture was never
 * warm however many people had already seen it: the feed missed on 72, the hovercard missed on
 * 88, the header missed on 128. Rounding up onto three rungs collapses all ten. The first
 * visitor to any surface pays; everyone after gets an edge hit against an `immutable` object.
 *
 * Rounding UP rather than to the nearest is what leaves this without a downside — every slot
 * stays supersampled, and none is ever upscaled into softness. */
const AVATAR_WIDTHS = [48, 96, 192, 384, 768]

/* The size a route with no slot to go on should ask for — the top slot rung, so a consumer that
   renders the URL as-is still gets a picture that holds up in the biggest box the app has.
   Pinned below the 768 rung, which only the profile picture viewer asks for. */
export const AVATAR_MAX_SIZE = 384 / AVATAR_PIXEL_DENSITY

/* Why every rung animates, including the small ones.
 *
 * The rungs under 192 used to take a first frame, on the reasoning that a 26px circle cannot
 * show motion while the per-frame encode is what ran the proxy past its budget and 502'd. Half
 * of that is true and the half that mattered is not: `still=1` does not skip a single byte of
 * the gateway fetch — resolveMedia downloads the whole source before sharp is handed it — so
 * the wait that produced the 502 was identical either way. It was four concurrent downloads of
 * one 13.6MB original, and the ladder above is what fixed it.
 *
 * What the downgrade actually cost was measured against the 61-frame GIF avatar in our own
 * users table: 55ms to encode at the 48 rung, 63ms at 96, once per CID and immutable on the CDN
 * afterwards. What it bought was a frozen picture in every slot 48 CSS px and under — the feed,
 * the nav, the hovercard, the follow lists — which is to say very nearly all of them.
 *
 * A caller that genuinely needs one frame says so; see the notification digest, whose reason is
 * the mail client rather than the encoder. */

/**
 * Resolves a profile picture at the ladder rung covering the slot it is laid out in — the one
 * way an avatar URL is built, on the server and in the browser alike. Sharing rungs across
 * surfaces is the entire point; see AVATAR_WIDTHS.
 * @param {string} src - Stored reference, in any shape resolveStorageImageUrl accepts.
 * @param {number} size - Laid-out width in CSS px. Pass AVATAR_MAX_SIZE when there is no slot.
 * @param {{ still?: boolean }} [options] - `still` freezes an animated source to its first frame,
 * for surfaces that cannot play one at all. Animation is the default everywhere else.
 * @returns {string|null} The proxy URL, or null when the reference carries no picture.
 */
export const resolveAvatarImageUrl = (src, size, { still = false } = {}) => {
  const target = size * AVATAR_PIXEL_DENSITY
  const width = AVATAR_WIDTHS.find((rung) => rung >= target) ?? AVATAR_WIDTHS[AVATAR_WIDTHS.length - 1]

  return resolveStorageImageUrl(src, { width, still })
}

/**
 * Resolves an image reference straight to the configured IPFS gateway, bypassing the sharp
 * proxy. This is the fallback for when the proxy's raced gateways don't hold a CID that the
 * gateway itself does — prefer resolveStorageImageUrl, which resizes; this returns the original
 * at full size. Built from the CID rather than reusing a stored CDN URL: the LUKSO `/image/`
 * route serves a re-encoded file about twice the size once its `?method=…&data=…` params are
 * missing, and the gateway host is ours to configure.
 * @param {string} src - The raw input string (IPFS CID, `ipfs://` URI, UP-cloud URL, or HTTP URL).
 * @returns {string|null} A direct gateway URL, or the plainly-resolved URL for non-IPFS shapes.
 */
export const resolveStorageGatewayUrl = (src) => {
  const cid = extractIPFSCid(src)
  if (cid) return gatewayUrl(cid)

  return resolveStorageUrl(src)
}
