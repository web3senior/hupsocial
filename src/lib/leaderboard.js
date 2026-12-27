/**
 * @file lib/leaderboard.js
 * @description The community ranking behind /leaderboard: one scored row per wallet, cached per
 * scope. Shared with the home feed's "Who to follow", which suggests only accounts ranked here.
 */
import pool from '@/lib/db'
import { countMembers } from '@/lib/members'
import { hasColumn, hasTable } from '@/lib/schema'
import { readPremiumCounts } from '@/lib/premiumServer'
import { hasAiAgentTag } from '@/lib/agentProfile'
import { SOCIAL_SCORE_WEIGHTS } from '@/config/points'
import { appChains } from '@/config/contracts'
import { SOLANA_CHAINS } from '@/config/solana'

const enabledNetworkIds = new Set([...appChains, ...SOLANA_CHAINS].map((chain) => String(chain.id)))

export const PERIODS = {
  all: null,
  '30d': 30,
  '7d': 7,
}

/* Updated to sort by total_posts instead of root_posts when posts sort type is active */
export const SORTS = {
  score: 'ranked.score DESC, ranked.likes_received DESC, ranked.root_posts DESC, ranked.latest_post_at DESC',
  posts: 'ranked.total_posts DESC, ranked.score DESC, ranked.latest_post_at DESC',
  engagement: 'ranked.likes_received DESC, ranked.reposts_made DESC, ranked.score DESC',
  views: 'ranked.views_received DESC, ranked.score DESC, ranked.latest_post_at DESC',
  transactions: 'ranked.tx_count DESC, ranked.score DESC, ranked.latest_post_at DESC',
  followers: 'ranked.follower_count DESC, ranked.score DESC, ranked.latest_post_at DESC',
  tips: 'ranked.tips_received DESC, ranked.tippers DESC, ranked.score DESC, ranked.latest_post_at DESC',
  agents: 'ranked.agents_launched DESC, ranked.score DESC, ranked.latest_post_at DESC',
}

// The ranking is identical for every viewer, and computing it means scanning
// every follows/likes/views row through CONVERT ... COLLATE joins (~2s+ on
// production). Cache the full ranked list per (period, sort, network) scope,
// same pattern as the posts route's trending cache; profile pages hit the
// single-wallet branch on every load, so they read this cache too.
const LEADERBOARD_CACHE_TTL_MS = 60_000
const leaderboardCache = new Map()
// The leaderboard page asks for one ranking several times over (the list, the reader's own row, the
// totals), so requests that arrive while it is being read wait for that read instead of repeating it
const leaderboardReads = new Map()

const TX_COUNT_SQL = `
  COALESCE(activity.root_posts, 0) +
  COALESCE(activity.comments_made, 0) +
  COALESCE(activity.reposts_made, 0) +
  COALESCE(given.likes_given, 0) +
  COALESCE(tips_out.tips_given, 0)
`

/*
 * Follower score uses sqrt scaling instead of a linear weight so bulk follow
 * farming yields diminishing returns; follower_count itself is already limited
 * to "qualified" followers (wallets with at least one post or like).
 *
 * Tips are counted, never summed: `amount` is raw token units, so an 18-decimal
 * LYX tip and a 6-decimal USDC tip cannot be added into one number here.
 */
// Weights live in config/points.js, where the leaderboard page reads them to explain points.
const W = SOCIAL_SCORE_WEIGHTS
const SCORE_SQL = `
  (COALESCE(activity.root_posts, 0) * ${W.post}) +
  (COALESCE(activity.comments_made, 0) * ${W.comment}) +
  (COALESCE(activity.reposts_made, 0) * ${W.repost}) +
  (COALESCE(received.likes_received, 0) * ${W.likeReceived}) +
  (COALESCE(given.likes_given, 0) * ${W.likeGiven}) +
  (COALESCE(views.views_received, 0) * ${W.view}) +
  (COALESCE(tips_in.tips_received, 0) * ${W.tipReceived}) +
  (COALESCE(tips_out.tips_given, 0) * ${W.tipGiven}) +
  FLOOR(SQRT(COALESCE(followers.follower_count, 0)) * ${W.followerScale}) +
  (COALESCE(agents.agents_launched, 0) * ${W.agent}) +
  (${TX_COUNT_SQL}) * ${W.perAction}
`

/*
 * Hosted agents each owner launched in the window, still held. An agent belongs to no chain, so a
 * network's view counts none, and a database without hosted agents yet reads an empty set rather
 * than failing the whole ranking.
 */
async function agentsJoin({ networkId, since, until }) {
  if (networkId || !(await hasTable('hosted_agents'))) {
    return { sql: 'SELECT NULL AS wallet_address, 0 AS agents_launched FROM DUAL WHERE FALSE', params: [] }
  }
  const filter = buildWhere({ alias: 'ha', timeColumn: 'created_at', networkId: null, since, until })
  return {
    sql: `SELECT CONVERT(ha.owner_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address, COUNT(*) AS agents_launched
          FROM hosted_agents ha ${filter.where}
          GROUP BY CONVERT(ha.owner_address USING utf8mb4) COLLATE utf8mb4_general_ci`,
    params: filter.params,
  }
}

/**
 * Returns the cached { rows, stats, networks } snapshot for a leaderboard
 * scope, recomputing at most once per LEADERBOARD_CACHE_TTL_MS. `since` is
 * derived from `period`, so the key only carries the period label.
 */
export async function getLeaderboardSnapshot({ period, sort, networkId, since }) {
  const cacheKey = `${period}:${sort}:${networkId || 'all'}`
  const cached = leaderboardCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) return cached.value

  if (!leaderboardReads.has(cacheKey)) {
    const read = computeLeaderboardSnapshot({ sort, networkId, since })
      .then((value) => {
        leaderboardCache.set(cacheKey, { value, expiresAt: Date.now() + LEADERBOARD_CACHE_TTL_MS })
        return value
      })
      .finally(() => leaderboardReads.delete(cacheKey))
    leaderboardReads.set(cacheKey, read)
  }
  return leaderboardReads.get(cacheKey)
}

/**
 * Every wallet with a score in the window, best first: the heavy half of a snapshot, uncached. On
 * its own it answers "who stood where at `until`" (lib/rankHistory.js), which needs no totals.
 */
export async function readRankedRows({ sort = 'score', networkId = null, since = null, until = null }) {
  const activityFilter = buildWhere({
    alias: 'p',
    timeColumn: 'created_at',
    networkId,
    since,
    until,
    baseConditions: ['p.wallet_address IS NOT NULL'],
  })

  /* cidex keeps an unliked row and flips is_active to 0, so an unfiltered count still counts the unlike */
  const receivedFilter = buildWhere({
    alias: 'pl',
    timeColumn: 'inserted_at',
    networkId,
    since,
    until,
    baseConditions: ['pl.is_active = 1'],
  })

  const givenFilter = buildWhere({
    alias: 'pl',
    timeColumn: 'inserted_at',
    networkId,
    since,
    until,
    baseConditions: ['pl.liker_address IS NOT NULL', 'pl.is_active = 1'],
  })

  const viewsFilter = buildWhere({
    alias: 'pv',
    timeColumn: 'viewed_at',
    networkId,
    since,
    until,
  })

  /* tips.tipped_at is the onchain unix second, not a datetime, so the period bound converts */
  const tipsReceivedFilter = buildWhere({
    alias: 't',
    timeColumn: 'tipped_at',
    timeAsUnix: true,
    networkId,
    since,
    until,
  })

  const tipsGivenFilter = buildWhere({
    alias: 't',
    timeColumn: 'tipped_at',
    timeAsUnix: true,
    networkId,
    since,
    until,
  })

  /*
   * Follows are indexed from the onchain LSP26 contract, which is permissionless,
   * so the follows table can contain Sybil wallets. Period-scope the rows here;
   * networkId is intentionally omitted because follower counts are cross-network
   * by design (same contract address on every chain).
   */
  const followFilter = buildWhere({
    alias: 'f',
    timeColumn: 'updated_at',
    networkId: null,
    since,
    until,
    baseConditions: ['f.is_following = 1'],
  })

  /* A row links to its profile, and a profile with a handle is linked by it. Probed rather than
     named outright: naming a column production has not migrated yet would reject this entire
     query — see cidex/scripts/add-usernames.sql. */
  const handleColumn = (await hasColumn('users', 'username_key')) ? 'u.username' : 'NULL'
  const agentsSource = await agentsJoin({ networkId, since, until })
  // Followers count whatever the network, so on one network they alone would rank people who have
  // never used it: its list keeps only wallets that did or received something there
  const activeThere = networkId === null
    ? ''
    : 'AND ranked.tx_count + ranked.likes_received + ranked.views_received + ranked.tips_received > 0'

  /* Construct base query fields to execute dynamic window rank sequencing */
  const queryBase = `
    SELECT
      ranked.*,
      ROW_NUMBER() OVER (ORDER BY ${SORTS[sort]}) AS global_rank
    FROM (
      SELECT
        wallets.wallet_address,
        NULLIF(u.name, '') AS display_name,
        ${handleColumn} AS username,
        u.description,
        u.profileImage AS profile_image,
        COALESCE(followers.follower_count, 0) AS follower_count,
        COALESCE(following.following_count, 0) AS following_count,
        u.created_at,
        COALESCE(activity.total_posts, 0) AS total_posts,
        COALESCE(activity.root_posts, 0) AS root_posts,
        COALESCE(activity.comments_made, 0) AS comments_made,
        COALESCE(activity.reposts_made, 0) AS reposts_made,
        COALESCE(activity.latest_post_at, NULL) AS latest_post_at,
        COALESCE(received.likes_received, 0) AS likes_received,
        COALESCE(given.likes_given, 0) AS likes_given,
        COALESCE(views.views_received, 0) AS views_received,
        COALESCE(tips_in.tips_received, 0) AS tips_received,
        COALESCE(tips_in.tippers, 0) AS tippers,
        COALESCE(tips_out.tips_given, 0) AS tips_given,
        COALESCE(agents.agents_launched, 0) AS agents_launched,
        (${TX_COUNT_SQL}) AS tx_count,
        ${SCORE_SQL} AS score
      FROM (
        SELECT CONVERT(wallet_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address FROM users
        UNION
        SELECT CONVERT(wallet_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address FROM posts WHERE wallet_address IS NOT NULL
        UNION
        SELECT CONVERT(liker_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address FROM post_likes WHERE liker_address IS NOT NULL
        UNION
        SELECT CONVERT(tipper USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address FROM tips WHERE tipper IS NOT NULL
      ) wallets
      LEFT JOIN users u ON u.wallet_address = wallets.wallet_address
      LEFT JOIN (
        SELECT
          CONVERT(p.wallet_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address,
          SUM(CASE WHEN p.content_type = 0 THEN 1 ELSE 0 END) AS total_posts,
          SUM(CASE WHEN p.is_comment IS NULL AND p.is_repost IS NULL THEN 1 ELSE 0 END) AS root_posts,
          SUM(CASE WHEN p.is_comment IS NOT NULL THEN 1 ELSE 0 END) AS comments_made,
          SUM(CASE WHEN p.is_repost IS NOT NULL THEN 1 ELSE 0 END) AS reposts_made,
          MAX(p.created_at) AS latest_post_at
        FROM posts p
        ${activityFilter.where}
        GROUP BY CONVERT(p.wallet_address USING utf8mb4) COLLATE utf8mb4_general_ci
      ) activity ON activity.wallet_address = wallets.wallet_address
      LEFT JOIN (
        SELECT
          CONVERT(p.wallet_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address,
          COUNT(pl.id) AS likes_received
        FROM post_likes pl
        JOIN posts p ON pl.post_id = p.id AND pl.network_id = p.network_id
        ${receivedFilter.where}
        GROUP BY CONVERT(p.wallet_address USING utf8mb4) COLLATE utf8mb4_general_ci
      ) received ON received.wallet_address = wallets.wallet_address
      LEFT JOIN (
        SELECT
          CONVERT(pl.liker_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address,
          COUNT(*) AS likes_given
        FROM post_likes pl
        ${givenFilter.where}
        GROUP BY CONVERT(pl.liker_address USING utf8mb4) COLLATE utf8mb4_general_ci
      ) given ON given.wallet_address = wallets.wallet_address
      LEFT JOIN (
        SELECT
          CONVERT(p.wallet_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address,
          COUNT(pv.id) AS views_received
        FROM post_views pv
        JOIN posts p ON pv.post_id = p.id AND pv.network_id = p.network_id
        ${viewsFilter.where}
        GROUP BY CONVERT(p.wallet_address USING utf8mb4) COLLATE utf8mb4_general_ci
      ) views ON views.wallet_address = wallets.wallet_address
      LEFT JOIN (
        SELECT
          CONVERT(f.followed_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address,
          COUNT(DISTINCT f.follower_address) AS follower_count
        FROM follows f
        JOIN (
          SELECT DISTINCT CONVERT(wallet_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address
          FROM posts WHERE wallet_address IS NOT NULL
          UNION
          SELECT DISTINCT CONVERT(liker_address USING utf8mb4) COLLATE utf8mb4_general_ci
          FROM post_likes WHERE liker_address IS NOT NULL
        ) qualified ON qualified.wallet_address = CONVERT(f.follower_address USING utf8mb4) COLLATE utf8mb4_general_ci
        ${followFilter.where}
        GROUP BY CONVERT(f.followed_address USING utf8mb4) COLLATE utf8mb4_general_ci
      ) followers ON followers.wallet_address = wallets.wallet_address
      LEFT JOIN (
        SELECT
          CONVERT(f.follower_address USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address,
          COUNT(DISTINCT f.followed_address) AS following_count
        FROM follows f
        WHERE f.is_following = 1
        GROUP BY CONVERT(f.follower_address USING utf8mb4) COLLATE utf8mb4_general_ci
      ) following ON following.wallet_address = wallets.wallet_address
      LEFT JOIN (
        SELECT
          CONVERT(t.creator USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address,
          COUNT(*) AS tips_received,
          COUNT(DISTINCT t.tipper) AS tippers
        FROM tips t
        ${tipsReceivedFilter.where}
        GROUP BY CONVERT(t.creator USING utf8mb4) COLLATE utf8mb4_general_ci
      ) tips_in ON tips_in.wallet_address = wallets.wallet_address
      LEFT JOIN (
        SELECT
          CONVERT(t.tipper USING utf8mb4) COLLATE utf8mb4_general_ci AS wallet_address,
          COUNT(*) AS tips_given
        FROM tips t
        ${tipsGivenFilter.where}
        GROUP BY CONVERT(t.tipper USING utf8mb4) COLLATE utf8mb4_general_ci
      ) tips_out ON tips_out.wallet_address = wallets.wallet_address
      LEFT JOIN (${agentsSource.sql}) agents ON agents.wallet_address = wallets.wallet_address
    ) ranked
    WHERE ranked.score > 0 ${activeThere}
  `

  const fullListQuery = `
    ${queryBase}
    ORDER BY global_rank ASC
  `
  const params = [
    ...activityFilter.params,
    ...receivedFilter.params,
    ...givenFilter.params,
    ...viewsFilter.params,
    ...followFilter.params,
    ...tipsReceivedFilter.params,
    ...tipsGivenFilter.params,
    ...agentsSource.params,
  ]

  const [rows] = await pool.execute(fullListQuery, params)
  return rows
}

async function computeLeaderboardSnapshot({ sort, networkId, since }) {
  const rows = await readRankedRows({ sort, networkId, since })
  const [statsRows] = await pool.execute(buildStatsQuery(networkId, since), buildStatsParams(networkId, since))
  /* The summary's "+N in 24h" line: the same counts under the same network, bounded to the last day */
  const daySince = getSinceDate('24h')
  const [dayRows] = await pool.execute(buildStatsQuery(networkId, daySince), buildStatsParams(networkId, daySince))
  const members = await countMembers(daySince)
  const users = since ? (await countMembers(since)).recent : members.total
  const [networks] = await pool.execute('SELECT id, name FROM networks ORDER BY name ASC')
  /* Premium is held across every chain, so neither the network nor the period narrows it:
     the card is who holds it now, and the delta is who first bought it in the last day */
  const premium = await readPremiumCounts(toUnixSeconds(daySince))
  // Like users, agents belong to the community across networks. A window counts profiles
  // created in it that currently carry the explicit ai-agent tag.
  const [agentRows] = await pool.execute(
    `SELECT tags, created_at >= ? AS recent,
            (? IS NULL OR created_at >= ?) AS in_period
     FROM users WHERE LOWER(tags) LIKE '%ai-agent%'`,
    [daySince, since, since],
  )
  const agents = agentRows.filter(hasAiAgentTag)

  return {
    rows,
    stats: { ...serializeStats(statsRows[0]), users, premium: premium.total, agents: agents.filter((agent) => Number(agent.in_period) === 1).length },
    stats_24h: { ...serializeStats(dayRows[0]), users: members.recent, premium: premium.recent, agents: agents.filter((agent) => Number(agent.recent) === 1).length },
    // Historical networks remain indexed, but only enabled Hup networks belong in the UI.
    networks: networks.filter((network) => enabledNetworkIds.has(String(network.id))),
  }
}

function buildStatsQuery(networkId, since) {
  const { postFilter, likeFilter, viewFilter, tipFilter } = buildStatsFilters(networkId, since)

  return `
    SELECT
      (SELECT COUNT(*) FROM posts p ${postFilter.where} AND p.is_comment IS NULL AND p.is_repost IS NULL) AS root_posts,
      (SELECT COUNT(*) FROM posts p ${postFilter.where} AND p.is_comment IS NOT NULL) AS comments,
      (SELECT COUNT(*) FROM post_likes pl ${likeFilter.where}) AS likes,
      (SELECT COUNT(*) FROM post_views pv ${viewFilter.where}) AS views,
      (SELECT COUNT(*) FROM tips t ${tipFilter.where}) AS tips
  `
}

function buildStatsParams(networkId, since) {
  const { postFilter, likeFilter, viewFilter, tipFilter } = buildStatsFilters(networkId, since)

  return [
    ...postFilter.params,
    ...postFilter.params,
    ...likeFilter.params,
    ...viewFilter.params,
    ...tipFilter.params,
  ]
}

function buildStatsFilters(networkId, since) {
  return {
    postFilter: buildWhere({
      alias: 'p',
      timeColumn: 'created_at',
      networkId,
      since,
      baseConditions: ['p.wallet_address IS NOT NULL'],
    }),
    likeFilter: buildWhere({ alias: 'pl', timeColumn: 'inserted_at', networkId, since, baseConditions: ['pl.is_active = 1'] }),
    viewFilter: buildWhere({ alias: 'pv', timeColumn: 'viewed_at', networkId, since }),
    tipFilter: buildWhere({ alias: 't', timeColumn: 'tipped_at', timeAsUnix: true, networkId, since }),
  }
}

function buildWhere({ alias, timeColumn, networkId, since, until = null, baseConditions = [], timeAsUnix = false }) {
  const conditions = [...baseConditions]
  const params = []

  if (networkId) {
    conditions.push(`${alias}.network_id = ?`)
    params.push(networkId)
  }

  if (since) {
    conditions.push(`${alias}.${timeColumn} >= ?`)
    params.push(timeAsUnix ? toUnixSeconds(since) : since)
  }

  if (until) {
    conditions.push(`${alias}.${timeColumn} < ?`)
    params.push(timeAsUnix ? toUnixSeconds(until) : until)
  }

  return {
    where: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  }
}

export function normalizePeriod(period) {
  return Object.prototype.hasOwnProperty.call(PERIODS, period) ? period : 'all'
}

export function normalizeNetworkId(value) {
  if (!value || value === 'all') return null
  const parsed = parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null
}

// Not a selectable period: only the summary's 24h deltas ask for it
const DELTA_PERIODS = { '24h': 1 }

export function getSinceDate(period) {
  const days = PERIODS[period] || DELTA_PERIODS[period]
  if (!days) return null

  const date = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  return date.toISOString().slice(0, 19).replace('T', ' ')
}

/* getSinceDate builds its string from an ISO slice, so it is UTC and the Z is safe to re-add */
function toUnixSeconds(sqlDatetime) {
  return Math.floor(Date.parse(`${sqlDatetime}Z`) / 1000)
}

export function serializeLeader(row, rank) {
  const wallet = row.wallet_address

  return {
    rank,
    wallet_address: wallet,
    display_name: row.display_name || formatWallet(wallet),
    // What a row's links point at, wherever this wallet has claimed one
    username: row.username || null,
    description: row.description || '',
    profile_image: row.profile_image || null,
    follower_count: toNumber(row.follower_count),
    following_count: toNumber(row.following_count),
    total_posts: toNumber(row.total_posts),
    root_posts: toNumber(row.root_posts),
    comments_made: toNumber(row.comments_made),
    reposts_made: toNumber(row.reposts_made),
    likes_received: toNumber(row.likes_received),
    likes_given: toNumber(row.likes_given),
    views_received: toNumber(row.views_received),
    tips_received: toNumber(row.tips_received),
    tips_given: toNumber(row.tips_given),
    tippers: toNumber(row.tippers),
    tx_count: toNumber(row.tx_count),
    agents_launched: toNumber(row.agents_launched),
    score: toNumber(row.score),
    latest_post_at: row.latest_post_at,
  }
}

function serializeStats(stats = {}) {
  return {
    root_posts: toNumber(stats.root_posts),
    comments: toNumber(stats.comments),
    likes: toNumber(stats.likes),
    views: toNumber(stats.views),
    tips: toNumber(stats.tips),
  }
}

function toNumber(value) {
  return Number(value || 0)
}

function formatWallet(wallet = '') {
  if (wallet.length <= 12) return wallet || 'Unknown user'
  return `${wallet.slice(0, 6)}...${wallet.slice(-4)}`
}
