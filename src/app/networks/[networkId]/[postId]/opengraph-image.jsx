/**
 * @file networks/[networkId]/[postId]/opengraph-image.jsx
 * @description Renders the link-preview card for a single post.
 *
 * Why a generated card instead of pointing og:image at the post's own photo: the previous tag
 * was /api/ipfs/file with FOUR query parameters, and Next escapes those ampersands to &amp; in
 * the attribute. A crawler that hands the URL back without decoding entities turns every
 * parameter after `cid` into `amp;w`, `amp;q`, `amp;fmt` — so the proxy never saw fmt=jpeg and
 * fell through to its WebP default, the one format X drops rather than render, behind a 200 so
 * nothing anywhere looked broken. The profile card is the control: /api/og?wallet=… renders on
 * X today, and it is the one image URL on the site with no ampersand in it.
 *
 * This route's URL carries a single cache-busting parameter Next appends itself
 * (…/opengraph-image?9865e547ac3922d6) and nothing else, so there is no ampersand to escape and
 * no parameter whose loss changes the output format.
 *
 * It also gives the posts that carry no media a card of their own. Two thirds of the feed is
 * text or an NFT listing, and every one of those shared the site logo — which made a shared
 * post look exactly like a shared home page.
 *
 * Every picture on the card is fetched through our own /api/ipfs/file proxy rather than from
 * the reference the row carries. A LUKSO profile picture is stored as an
 * api.universalprofile.cloud/image/… URL, and that host stalls for 10-30s on a cold CID — so
 * the card sat on the avatar for its whole timeout and a fresh share cost 7.5s, past what X's
 * crawler waits. The proxy races gateways, and its objects sit on the CDN `immutable` at the
 * widths the app already asks for, so the first render after a post is usually a CDN hit.
 */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import makeBlockie from 'ethereum-blockies-base64'
import { ImageResponse } from 'next/og'
import pool from '@/lib/db'
import { isEvmAddress, normalizeAddress, shortAddress } from '@/lib/address'
import { getChainIconSvg } from '@/lib/chains'
import { readUniversalProfile } from '@/lib/lukso'
import { getNftMetadata } from '@/lib/nftMetadataCache'
import { truncateToRuns, summarizePostContent } from '@/lib/postSummary'
import { getPostPreviewText } from '@/lib/postPreview'
import { readPublicPost } from '@/lib/postRows'
import { OG_FONTS, OG_FONT_FAMILY, resolveArtworkUrl, svgToPngDataUri, toFetchable, toPngDataUri } from '@/lib/ogImage'
import { defaultPfp } from '@/lib/pfp'
import { resolveAvatarImageUrl } from '@/lib/storageHelper'

export const runtime = 'nodejs'

/* 1.91:1 — the ratio X, Facebook and LinkedIn all crop a large card to */
export const size = { width: 1200, height: 630 }

export const contentType = 'image/png'

/* `alt` is a static export, so it cannot describe the individual post; the title and
   description tags carry that. This only has to say what the picture is. */
export const alt = 'A post on Hup'

/* The card is a pure function of the post, but counts drift and posts can be edited or
   deleted, so it is a shared-cache TTL rather than the immutable the CID proxy uses. The
   s-maxage is the part that matters: without it every crawler that scraped a link paid the
   full gateway fetch plus a satori render again. */
const CACHE_CONTROL = 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400'

/* A source that never answers must not hold the card open, but the bar has to clear what a
   cold proxy miss actually costs — the raced gateways answer a CID nobody has warmed in 3-4s,
   so a shorter budget dropped artwork at random. The avatar and the artwork are fetched in
   parallel, so the card waits for the slower of the two, and only the first crawler pays it —
   s-maxage serves the rest from the CDN. */
const ARTWORK_TIMEOUT_MS = 6000

/* The avatar is decoration; the artwork and the words are the card. A text post has nothing
   else to wait on, so an avatar that misses the CDN must not cost the crawler the whole artwork
   budget — the header falls back to an initial and the card still ships inside X's patience. */
const AVATAR_TIMEOUT_MS = 2500

/* The avatar is laid out at 88px; resolveAvatarImageUrl turns that into the same proxy rung the
   profile header asks for, which is what makes it a CDN hit rather than a gateway fetch */
const AVATAR_SLOT_PX = 88

/* Video posters and NFT artwork are fetched at the widths Gallery.jsx and TradeCard.jsx already
   request, for the same reason: a width nobody else asks for is a cold object every time */
const POSTER_WIDTH = 640
const NFT_IMAGE_WIDTH = 512

/* Whether the author is a Universal Profile is decided the way the feed decides it — LUKSO
   either serves an LSP3 document for the address or it does not — but on a much tighter clock than
   the profile API's. This is one badge on a card a crawler is already waiting on, so a slow read
   has to cost the badge rather than the render. */
const UP_LOOKUP_TIMEOUT_MS = 1500

/* The identity row is the feed's own, blown up. Everything beside the avatar is sized off this
   ratio rather than eyeballed, so the badges keep the proportions Profile.module.scss gives them
   against its 36px avatar. */
const IDENTITY_SCALE = AVATAR_SLOT_PX / 36

/* 14px in the feed, for both the chain logo and the UP mark */
const BADGE_PX = Math.round(14 * IDENTITY_SCALE)

/* The blockie over the avatar's bottom-right corner: 12px, ringed, and overhanging by 4px */
const FINGERPRINT_PX = Math.round(12 * IDENTITY_SCALE)
const FINGERPRINT_RING_PX = Math.round(2 * IDENTITY_SCALE)
const FINGERPRINT_OVERHANG_PX = Math.round(4 * IDENTITY_SCALE)

const COLORS = {
  background: '#191B1A',
  border: '#2E322F',
  text: '#F2F5F3',
  muted: '#7E847F',
  accent: '#A4A9A5',
  /* --fingerprint-border resolves to --surface in the dark theme */
  fingerprint: '#2A2A2A',
}

/* The UP mark the feed shows beside a Universal Profile's name. Read once at module scope rather
   than per request — it is 14KB that never changes, and inlining a local asset this way is what
   Next's own opengraph-image guidance prescribes. A failed read costs the badge, never the card. */
const UP_LOGO_SRC = await readFile(join(process.cwd(), 'public', 'up.png'), 'base64')
  .then((data) => `data:image/png;base64,${data}`)
  .catch((error) => {
    console.warn('[post-og] UP mark unavailable:', error.message)
    return null
  })

const styles = {
  container: {
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: COLORS.background,
    color: COLORS.text,
    padding: '56px 60px',
    ...(OG_FONTS ? { fontFamily: OG_FONT_FAMILY } : {}),
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: '24px',
  },
  /* Positioned so the fingerprint can hang off its corner the way it does in the feed */
  avatarSlot: {
    position: 'relative',
    display: 'flex',
    flexShrink: 0,
  },
  avatar: {
    width: '88px',
    height: '88px',
    borderRadius: '50%',
    border: `3px solid ${COLORS.border}`,
    objectFit: 'cover',
  },
  fingerprint: {
    position: 'absolute',
    bottom: `-${FINGERPRINT_RING_PX / 2}px`,
    right: `-${FINGERPRINT_OVERHANG_PX}px`,
    width: `${FINGERPRINT_PX}px`,
    height: `${FINGERPRINT_PX}px`,
    borderRadius: `${Math.round(4 * IDENTITY_SCALE)}px`,
    border: `${FINGERPRINT_RING_PX}px solid ${COLORS.fingerprint}`,
  },
  avatarFallback: {
    width: '88px',
    height: '88px',
    borderRadius: '50%',
    border: `3px solid ${COLORS.border}`,
    backgroundColor: '#2E322F',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '40px',
    color: COLORS.accent,
  },
  identity: {
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
  },
  nameRow: {
    display: 'flex',
    alignItems: 'center',
    gap: `${Math.round(4 * IDENTITY_SCALE)}px`,
  },
  displayName: {
    fontSize: '42px',
    color: COLORS.text,
    lineHeight: 1.1,
  },
  badge: {
    width: `${BADGE_PX}px`,
    height: `${BADGE_PX}px`,
  },
  handle: {
    fontSize: '26px',
    color: COLORS.muted,
    marginTop: '6px',
  },
  chip: {
    marginLeft: 'auto',
    display: 'flex',
    alignItems: 'center',
    fontSize: '24px',
    color: COLORS.accent,
    backgroundColor: '#232624',
    border: `1px solid ${COLORS.border}`,
    borderRadius: '999px',
    padding: '10px 24px',
  },
  body: {
    display: 'flex',
    flex: 1,
    alignItems: 'center',
    gap: '44px',
    marginTop: '40px',
    minHeight: 0,
  },
  text: {
    display: 'flex',
    flex: 1,
    color: COLORS.text,
    lineHeight: 1.35,
  },
  /* The gap stands in for the space character, so it is Geist's own space advance */
  words: {
    flexWrap: 'wrap',
    columnGap: '0.24em',
  },
  word: {
    display: 'flex',
  },
  media: {
    width: '380px',
    height: '380px',
    borderRadius: '28px',
    border: `1px solid ${COLORS.border}`,
    objectFit: 'cover',
  },
  /* A wordless post has no text column to sit beside, so the artwork takes the whole band */
  mediaWide: {
    width: '100%',
    height: '100%',
  },
  footer: {
    display: 'flex',
    alignItems: 'center',
    marginTop: '36px',
  },
  brand: {
    display: 'flex',
    alignItems: 'center',
    gap: '12px',
    fontSize: '28px',
    color: COLORS.muted,
  },
  stats: {
    marginLeft: 'auto',
    display: 'flex',
    fontSize: '26px',
    color: COLORS.muted,
  },
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

const capitalize = (text) => (text ? text[0].toUpperCase() + text.slice(1) : text)

/* Long posts step down so the block keeps filling the card instead of overflowing it */
const fontSizeFor = (length) => {
  if (length <= 70) return 54
  if (length <= 150) return 44
  if (length <= 240) return 36
  return 30
}

const IMAGE_OPTIONS = { ...size, ...(OG_FONTS ? { fonts: OG_FONTS } : {}) }

/* Hebrew through Arabic presentation forms: a flex row of words would lay these out backwards */
const RTL_PATTERN = /[֐-ࣿיִ-﷿ﹰ-﻿]/

const runStyle = (run) => ({
  ...(run.bold ? { fontWeight: 700 } : {}),
  ...(run.italic ? { fontStyle: 'italic' } : {}),
  ...(run.strike ? { textDecoration: 'line-through' } : {}),
})

/* A word is a list of segments because emphasis can start mid-word: "(**bo**ld)" is one word */
const toWords = (runs) => {
  const words = [[]]

  for (const run of runs) {
    for (const part of run.text.split(/(\s+)/)) {
      if (!part) continue
      if (part.trim()) words.at(-1).push({ ...run, text: part })
      else if (words.at(-1).length) words.push([])
    }
  }

  return words.filter((word) => word.length)
}

/**
 * The post's words with their emphasis drawn. Satori lays a styled span out as a flex item, not
 * as inline text, so a run that wraps would wrap as a block of its own — each word is an item
 * instead. Unstyled text stays one node, which is also what right-to-left scripts need.
 */
const PostText = ({ runs }) => {
  const plain = runs.map((run) => run.text).join('')
  const style = { ...styles.text, fontSize: `${fontSizeFor(plain.length)}px` }
  const isStyled = runs.some((run) => run.bold || run.italic || run.strike)

  if (!isStyled || RTL_PATTERN.test(plain)) return <div style={style}>{plain}</div>

  return (
    <div style={{ ...style, ...styles.words }}>
      {toWords(runs).map((word, index) => (
        <div key={index} style={styles.word}>
          {word.map((segment, part) => (
            <span key={part} style={runStyle(segment)}>
              {segment.text}
            </span>
          ))}
        </div>
      ))}
    </div>
  )
}

/**
 * The author's Universal Profile, or null when the wallet publishes none.
 *
 * Read in-process rather than through our own profile API: that endpoint would re-resolve the
 * avatar, the badge and the origin the card has no use for, over an HTTP hop back into
 * ourselves. Only EVM addresses are asked about — a Solana author is not a UP, and base58 must
 * not be lowercased on the way to the chain.
 *
 * @param {string} address
 * @returns {Promise<Object|null>}
 */
const resolveUniversalProfile = async (address) => {
  if (!isEvmAddress(address)) return null

  const { profile } = await readUniversalProfile(address, { timeoutMs: UP_LOOKUP_TIMEOUT_MS })

  /* The same bar the profile API sets before it calls a row a universal_profile: an ERC725Y
     account with no name is a contract that happens to answer, not a profile. */
  return profile?.name || profile?.fullName ? profile : null
}

/**
 * The artwork a post should show, in the order a reader would expect to see it.
 * Video posts carry a separately pinned poster frame (see NewPost.jsx) — the previous card
 * only ever looked for `type === 'image'`, so every Shorts share fell back to the site logo.
 *
 * @param {Object} post - The post row from the API.
 * @param {string} baseUrl
 * @returns {Promise<string|null>} A fetchable URL, or null when the post carries no artwork.
 */
const resolvePostArtwork = async (post, baseUrl) => {
  const items = post?.content?.elements?.find((element) => element?.type === 'media')?.data?.items || []

  const image = items.find((item) => item?.type === 'image' && item?.cid)
  if (image) return resolveArtworkUrl(image.cid, baseUrl)

  const video = items.find((item) => item?.type === 'video' && item?.poster)
  if (video) return resolveArtworkUrl(video.poster, baseUrl, { width: POSTER_WIDTH })

  /* An NFT listing keeps its artwork in token metadata rather than on the post, so it takes
     a listing row plus a metadata lookup. Both are read in-process — two HTTP hops back into
     our own API would serialize into more time than a crawler is willing to wait — and
     allowStale takes whatever the cache already holds rather than paying an RPC round trip
     for a picture. Best-effort throughout: the card is worth more with the piece on it, but
     never worth stalling for. */
  if (post?.nft_listing_id) {
    try {
      const [rows] = await pool.execute(
        `SELECT collection, token_id, is_lsp8 FROM nft_listings WHERE network_id = ? AND listing_id = ? LIMIT 1`,
        [post.network_id, post.nft_listing_id],
      )
      const listing = rows[0]
      if (!listing?.collection) return null

      const result = await getNftMetadata({
        chainId: post.network_id,
        collection: listing.collection,
        tokenId: listing.token_id,
        isLsp8: Boolean(listing.is_lsp8),
        baseUrl,
        allowStale: true,
      })

      return resolveArtworkUrl(result?.metadata?.image, baseUrl, { width: NFT_IMAGE_WIDTH, still: true })
    } catch (error) {
      console.warn('[post-og] NFT artwork lookup failed:', error.message)
      return null
    }
  }

  return null
}

/* The Hup mark, flattened out of the clipPath the profile card wraps it in — satori's
   clip-path support does not cover a referenced <clipPath>, and the glyph does not need one. */
const Logomark = () => (
  <svg width="34" height="34" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path
      fillRule="evenodd"
      clipRule="evenodd"
      d="M18.6806 3.1875L10.875 6.56655V41.3595L18.6806 44.7498L26.6889 41.3595V35.7277L31.8138 38.0367L37.1077 35.7277V12.2208L31.8138 10.0019L26.6889 12.2208V6.56655L18.6806 3.1875ZM18.9059 40.8526V7.14098L23.2198 8.97693V22.1777H31.8138V12.57L34.8437 13.9329V34.1058L31.8138 35.3898V25.5117H23.2198V39.0166L18.9059 40.8526Z"
      fill={COLORS.muted}
    />
  </svg>
)

/**
 * The branded card shown when a post cannot be resolved at all, so og:image is never a 404.
 */
const FallbackCard = () => (
  <div style={{ ...styles.container, alignItems: 'center', justifyContent: 'center' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
      <Logomark />
      <span style={{ fontSize: '56px', color: COLORS.text }}>Hup</span>
    </div>
    <span style={{ fontSize: '30px', color: COLORS.muted, marginTop: '18px' }}>A decentralized social network</span>
  </div>
)

/**
 * Materializes an ImageResponse into bytes here rather than handing it back to Next.
 *
 * Two reasons. Satori throws on scripts the bundled Geist cannot shape — Persian and Arabic
 * posts fail with "lookupType: 5 - substFormat: 3 is not yet supported" — and because the
 * render is lazy that error would otherwise escape as a 500 from a route with no catch left.
 * Rendering it here means a shaping failure can retry without the post text instead of losing
 * the card. It also lets the response carry its own Cache-Control.
 *
 * @param {Function} build - Receives whether text is allowed, returns the element to render.
 * @returns {Promise<Buffer>}
 */
const render = async (build) => {
  try {
    return Buffer.from(await new ImageResponse(build(true), IMAGE_OPTIONS).arrayBuffer())
  } catch (error) {
    console.warn('[post-og] render failed, retrying without post text:', error.message)
    return Buffer.from(await new ImageResponse(build(false), IMAGE_OPTIONS).arrayBuffer())
  }
}

export default async function Image({ params }) {
  const { networkId, postId } = await params
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL?.replace(/\/$/, '') || 'http://localhost:3000'

  try {
    const post = await readPublicPost(networkId, postId)
    if (!post) {
      return new Response(await render(() => <FallbackCard />), {
        headers: { 'Content-Type': contentType, 'Cache-Control': CACHE_CONTROL },
      })
    }

    const [bodyText, avatar, artwork, universalProfile, chainLogo] = await Promise.all([
      getPostPreviewText(post),
      toPngDataUri(toFetchable(resolveAvatarImageUrl(post.profile_image || defaultPfp(post.wallet_address), AVATAR_SLOT_PX), baseUrl), AVATAR_SLOT_PX * 2, AVATAR_TIMEOUT_MS, { background: COLORS.background }),
      resolvePostArtwork(post, baseUrl).then((url) => toPngDataUri(url, 760, ARTWORK_TIMEOUT_MS, { background: COLORS.background })),
      /* Both of these sit inside the artwork's own wait, so the identity row costs the card
         nothing it was not already spending */
      resolveUniversalProfile(post.wallet_address),
      svgToPngDataUri(getChainIconSvg(post.network_id), BADGE_PX),
    ])

    /* The blockie is derived, not fetched — the same fingerprint the feed draws over the avatar,
       from the same normalized address */
    const fingerprint = post.wallet_address ? makeBlockie(normalizeAddress(post.wallet_address)) : null

    /* A post with artwork gets less room for words, so it is cut shorter */
    const runs = truncateToRuns(bodyText, artwork ? 180 : 300)
    const text = runs.map((run) => run.text).join('')

    /* A post with neither words nor artwork still has to say something. The header already
       names the author, so the headline carries only what they did — the same phrasing the
       description tag uses, with the name in front of it there instead. */
    const headline = capitalize(summarizePostContent(post))
    const name = post.display_name || shortAddress(post.wallet_address)
    const stats = [
      [post.total_likes, 'like'],
      [post.total_reposts, 'repost'],
      [post.total_comments, 'comment'],
    ]
      .filter(([count]) => Number(count) > 0)
      .map(([count, label]) => `${compact.format(Number(count))} ${label}${Number(count) === 1 ? '' : 's'}`)
      .join('  ·  ')

    const buffer = await render((withText) => (
      <div style={styles.container}>
        <div style={styles.header}>
          <div style={styles.avatarSlot}>
            {avatar ? <img src={avatar} alt="" style={styles.avatar} /> : <div style={styles.avatarFallback}>{(name[0] || 'H').toUpperCase()}</div>}
            {fingerprint ? <img src={fingerprint} alt="" style={styles.fingerprint} /> : null}
          </div>
          <div style={styles.identity}>
            <div style={styles.nameRow}>
              <span style={styles.displayName}>{name}</span>
              {chainLogo ? <img src={chainLogo} alt="" style={styles.badge} /> : null}
              {universalProfile && UP_LOGO_SRC ? <img src={UP_LOGO_SRC} alt="" style={styles.badge} /> : null}
            </div>
            <span style={styles.handle}>{shortAddress(post.wallet_address)}</span>
          </div>
          {post.network_name ? <div style={styles.chip}>{post.network_name}</div> : null}
        </div>

        <div style={styles.body}>
          {withText && text ? (
            <PostText runs={runs} />
          ) : artwork ? null : (
            /* Nothing to letter and nothing to show, so a headline takes the whole card. Text
               that exists but could not be shaped says so rather than claiming the post is
               empty — that is the Persian and Arabic case, where the words are there and only
               the drawing of them failed. */
            <div style={{ ...styles.text, fontSize: '48px', color: COLORS.accent, alignItems: 'center' }}>{text ? 'Read this post on Hup' : headline}</div>
          )}
          {artwork ? <img src={artwork} alt="" style={{ ...styles.media, ...(withText && text ? {} : styles.mediaWide) }} /> : null}
        </div>

        <div style={styles.footer}>
          <div style={styles.brand}>
            <Logomark />
            <span>hup.social</span>
          </div>
          {stats ? <div style={styles.stats}>{stats}</div> : null}
        </div>
      </div>
    ))

    return new Response(buffer, {
      headers: { 'Content-Type': contentType, 'Cache-Control': CACHE_CONTROL },
    })
  } catch (error) {
    console.error('[post-og] card generation failed:', error.message)
    return new Response(await render(() => <FallbackCard />), {
      headers: { 'Content-Type': contentType, 'Cache-Control': CACHE_CONTROL },
    })
  }
}
