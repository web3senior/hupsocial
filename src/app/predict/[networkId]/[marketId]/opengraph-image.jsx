/**
 * @file predict/[networkId]/[marketId]/opengraph-image.jsx
 * @description Renders the link-preview card for a prediction market, so a shared market shows
 * its question and live odds on X, Telegram and the rest the way a shared post shows its words.
 *
 * Built the same way as the post card (networks/[networkId]/[postId]/opengraph-image.jsx): the
 * route URL carries no query string of our own, the row is read in-process rather than over
 * HTTP back into our API, artwork goes through the IPFS proxy on a timeout, and the response is
 * rendered to bytes here so a shaping failure retries without text instead of returning a 500.
 */

import { formatEther, zeroAddress } from 'viem'
import { ImageResponse } from 'next/og'
import pool from '@/lib/db'
import { shortAddress } from '@/lib/address'
import { getChainIconSvg, resolveChain } from '@/lib/chains'
import { marketStatus, outcomeColor, parseJsonArray, toRelative } from '@/lib/predict'
import { OG_FONTS, OG_FONT_FAMILY, resolveArtworkUrl, svgToPngDataUri, toPngDataUri } from '@/lib/ogImage'

export const runtime = 'nodejs'

/* 1.91:1 — the ratio X, Facebook and LinkedIn all crop a large card to */
export const size = { width: 1200, height: 630 }

export const contentType = 'image/png'

export const alt = 'A prediction market on Hup'

/* Odds move with every bet, so this is a short shared-cache TTL: fresh enough that a share
   shows current odds, long enough that a burst of crawlers costs one render */
const CACHE_CONTROL = 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600'

/* Same budget the post card gives artwork: a cold proxy miss costs 3-4s */
const ARTWORK_TIMEOUT_MS = 6000

/* The card has room for this many outcome rows; the rest are summarized */
const MAX_OUTCOMES = 4

const CHAIN_BADGE_PX = 30

const COLORS = {
  background: '#191B1A',
  border: '#2E322F',
  track: '#232624',
  text: '#F2F5F3',
  muted: '#7E847F',
  accent: '#A4A9A5',
}

/* Status pill colors, one per marketStatus() key */
const STATUS_COLORS = {
  open: '#1baf7a',
  upcoming: '#2a78d6',
  awaiting: '#eda100',
  resolved: '#A4A9A5',
  refunding: '#e34948',
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 })

const IMAGE_OPTIONS = { ...size, ...(OG_FONTS ? { fonts: OG_FONTS } : {}) }

const styles = {
  container: {
    width: '100%',
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
    backgroundColor: COLORS.background,
    color: COLORS.text,
    padding: '52px 60px',
    ...(OG_FONTS ? { fontFamily: OG_FONT_FAMILY } : {}),
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    gap: '16px',
  },
  pill: {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
    fontSize: '24px',
    color: COLORS.accent,
    backgroundColor: COLORS.track,
    border: `1px solid ${COLORS.border}`,
    borderRadius: '999px',
    padding: '8px 22px',
  },
  dot: {
    width: '12px',
    height: '12px',
    borderRadius: '50%',
  },
  chain: {
    marginLeft: 'auto',
  },
  body: {
    display: 'flex',
    flex: 1,
    gap: '44px',
    marginTop: '32px',
    minHeight: 0,
  },
  main: {
    display: 'flex',
    flexDirection: 'column',
    flex: 1,
    minWidth: 0,
  },
  title: {
    display: 'flex',
    color: COLORS.text,
    lineHeight: 1.25,
  },
  outcomes: {
    display: 'flex',
    flexDirection: 'column',
    gap: '12px',
    marginTop: 'auto',
  },
  outcome: {
    position: 'relative',
    display: 'flex',
    alignItems: 'center',
    height: '52px',
    borderRadius: '14px',
    backgroundColor: COLORS.track,
    overflow: 'hidden',
  },
  outcomeFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    bottom: 0,
    opacity: 0.45,
  },
  outcomeLabel: {
    display: 'flex',
    flex: 1,
    paddingLeft: '20px',
    fontSize: '26px',
    color: COLORS.text,
  },
  outcomeShare: {
    display: 'flex',
    paddingRight: '20px',
    fontSize: '26px',
    fontWeight: 700,
    color: COLORS.text,
  },
  more: {
    display: 'flex',
    fontSize: '22px',
    color: COLORS.muted,
  },
  artwork: {
    width: '300px',
    height: '300px',
    borderRadius: '28px',
    border: `1px solid ${COLORS.border}`,
    objectFit: 'cover',
    flexShrink: 0,
  },
  footer: {
    display: 'flex',
    alignItems: 'center',
    marginTop: '32px',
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

/* Long questions step down so the title keeps its block instead of pushing the odds off */
const titleSizeFor = (length, hasArtwork) => {
  const scale = hasArtwork ? 0.9 : 1
  if (length <= 50) return Math.round(56 * scale)
  if (length <= 100) return Math.round(46 * scale)
  if (length <= 160) return Math.round(38 * scale)
  return Math.round(32 * scale)
}

const clip = (text, max) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)

/* The Hup mark, as the post card draws it */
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

/** The branded card for a market that cannot be read, so og:image is never a 404. */
const FallbackCard = () => (
  <div style={{ ...styles.container, alignItems: 'center', justifyContent: 'center' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
      <Logomark />
      <span style={{ fontSize: '56px', color: COLORS.text }}>Hup Predict</span>
    </div>
    <span style={{ fontSize: '30px', color: COLORS.muted, marginTop: '18px' }}>Bet on outcomes with friends</span>
  </div>
)

/**
 * Renders to bytes here rather than handing Next a lazy ImageResponse — satori throws on scripts
 * the bundled font cannot shape, and this is where that can retry without the market's text.
 * @param {(withText: boolean) => import('react').ReactElement} build
 * @returns {Promise<Buffer>}
 */
const render = async (build) => {
  try {
    return Buffer.from(await new ImageResponse(build(true), IMAGE_OPTIONS).arrayBuffer())
  } catch (error) {
    console.warn('[market-og] render failed, retrying without market text:', error.message)
    return Buffer.from(await new ImageResponse(build(false), IMAGE_OPTIONS).arrayBuffer())
  }
}

const respond = (buffer) => new Response(buffer, { headers: { 'Content-Type': contentType, 'Cache-Control': CACHE_CONTROL } })

/**
 * The market row plus its bettor count, straight from the index.
 * @returns {Promise<Object|null>}
 */
const readMarket = async (networkId, marketId) => {
  const [rows] = await pool.execute(
    `SELECT m.network_id, m.market_id, m.creator AS wallet_address, m.token, m.state, m.betting_opens_at,
            m.betting_deadline, m.closed_at, m.outcome_count, m.winning_outcome, m.title, m.outcome_labels,
            m.outcome_pools, CAST(m.total_pool AS CHAR) AS total_pool, m.image_cid, m.category,
            mc.label AS category_label, u.name AS display_name,
            (SELECT COUNT(DISTINCT b.bettor) FROM market_bets b WHERE b.network_id = m.network_id AND b.market_id = m.market_id) AS bettor_count
     FROM markets m
     LEFT JOIN users u ON u.wallet_address = m.creator
     LEFT JOIN market_categories mc ON mc.slug = m.category
     WHERE m.network_id = ? AND m.market_id = ?
     LIMIT 1`,
    [networkId, marketId],
  )
  return rows[0] ?? null
}

/** "42 bettors · 1.2K LYX · closes in 3d" — only the parts this market has. */
const statsLine = (market, status, chain) => {
  const parts = []
  const bettors = Number(market.bettor_count) || 0
  if (bettors > 0) parts.push(`${compact.format(bettors)} ${bettors === 1 ? 'bettor' : 'bettors'}`)

  /* Token decimals need an RPC read the crawler will not wait for, so volume is shown for
     native-currency markets only — the odds already say where the money is */
  const isNative = !market.token || market.token.toLowerCase() === zeroAddress
  if (isNative && BigInt(market.total_pool || '0') > 0n) {
    parts.push(`${compact.format(Number(formatEther(BigInt(market.total_pool))))} ${chain?.nativeCurrency?.symbol || ''}`.trim())
  }

  if (status.key === 'open') parts.push(`closes ${toRelative(market.betting_deadline)}`)
  if (status.key === 'upcoming') parts.push(`opens ${toRelative(market.betting_opens_at)}`)
  return parts.join('  ·  ')
}

export default async function Image({ params }) {
  const { networkId, marketId } = await params
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL?.replace(/\/$/, '') || 'http://localhost:3000'

  try {
    if (!/^\d+$/.test(String(networkId)) || !/^\d+$/.test(String(marketId))) return respond(await render(() => <FallbackCard />))

    const market = await readMarket(Number(networkId), marketId)
    if (!market) return respond(await render(() => <FallbackCard />))

    const chain = resolveChain(market.network_id)
    const [artwork, chainLogo] = await Promise.all([
      toPngDataUri(resolveArtworkUrl(market.image_cid, baseUrl, { width: 640 }), 600, ARTWORK_TIMEOUT_MS, { background: COLORS.background }),
      svgToPngDataUri(getChainIconSvg(market.network_id), CHAIN_BADGE_PX),
    ])

    const status = marketStatus(market)
    const labels = parseJsonArray(market.outcome_labels)
    const pools = parseJsonArray(market.outcome_pools)
    const totalPool = BigInt(market.total_pool || '0')
    const outcomeCount = Number(market.outcome_count) || labels.length
    const winner = status.key === 'resolved' && market.winning_outcome !== null ? Number(market.winning_outcome) : null

    const outcomes = Array.from({ length: Math.min(outcomeCount, MAX_OUTCOMES) }, (_, index) => {
      const raw = labels[index]
      const label = (typeof raw === 'string' ? raw : raw?.label) || `Outcome ${index + 1}`
      const pool = BigInt(pools[index] ?? '0')
      const share = totalPool > 0n ? Number((pool * 10000n) / totalPool) / 100 : null
      return { index, label: clip(label, 40), share }
    })

    const title = clip(market.title || 'Untitled market', 200)
    const creator = market.display_name || shortAddress(market.wallet_address)
    const stats = statsLine(market, status, chain)

    const buffer = await render((withText) => (
      <div style={styles.container}>
        <div style={styles.header}>
          <div style={styles.pill}>
            <div style={{ ...styles.dot, backgroundColor: STATUS_COLORS[status.key] || COLORS.accent }} />
            <span>{status.label}</span>
          </div>
          {withText && market.category_label ? <div style={styles.pill}>{market.category_label}</div> : null}
          <div style={{ ...styles.pill, ...styles.chain }}>
            {chainLogo ? <img src={chainLogo} alt="" width={CHAIN_BADGE_PX} height={CHAIN_BADGE_PX} /> : null}
            <span>{chain?.name || `Chain ${market.network_id}`}</span>
          </div>
        </div>

        <div style={styles.body}>
          <div style={styles.main}>
            <div style={{ ...styles.title, fontSize: `${titleSizeFor(title.length, Boolean(artwork))}px` }}>
              {withText ? title : 'Prediction market on Hup'}
            </div>

            <div style={styles.outcomes}>
              {outcomes.map((outcome) => (
                <div
                  key={outcome.index}
                  style={{ ...styles.outcome, ...(winner === outcome.index ? { border: `2px solid ${outcomeColor(outcome.index, outcomeCount)}` } : {}) }}
                >
                  <div
                    style={{
                      ...styles.outcomeFill,
                      width: `${outcome.share ?? 0}%`,
                      backgroundColor: outcomeColor(outcome.index, outcomeCount),
                    }}
                  />
                  <span style={styles.outcomeLabel}>
                    {withText ? outcome.label : `Outcome ${outcome.index + 1}`}
                    {winner === outcome.index ? '  ·  Winner' : ''}
                  </span>
                  {outcome.share !== null ? <span style={styles.outcomeShare}>{`${Math.round(outcome.share)}%`}</span> : null}
                </div>
              ))}
              {outcomeCount > MAX_OUTCOMES ? <span style={styles.more}>{`+${outcomeCount - MAX_OUTCOMES} more outcomes`}</span> : null}
            </div>
          </div>
          {artwork ? <img src={artwork} alt="" style={styles.artwork} /> : null}
        </div>

        <div style={styles.footer}>
          <div style={styles.brand}>
            <Logomark />
            <span>{withText ? `hup.social  ·  by ${clip(creator, 28)}` : 'hup.social'}</span>
          </div>
          {stats ? <div style={styles.stats}>{stats}</div> : null}
        </div>
      </div>
    ))

    return respond(buffer)
  } catch (error) {
    console.error('[market-og] card generation failed:', error.message)
    return respond(await render(() => <FallbackCard />))
  }
}
