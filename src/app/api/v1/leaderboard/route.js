import { NextResponse } from 'next/server'
import {
  SORTS,
  getLeaderboardSnapshot,
  getSinceDate,
  normalizeNetworkId,
  normalizePeriod,
  serializeLeader,
} from '@/lib/leaderboard'
import { readHeldAchievementIds } from '@/lib/achievementsServer'
import { pastRanks, withPreviousRank } from '@/lib/rankHistory'

export const runtime = 'nodejs'

// The gift mini app's admin page runs on its own origin (a static host, not hup.social), and
// builds a round's eligible list from this ranking — so it has to be readable cross-origin. Same
// treatment as the miner routes: this is public read-only data the app already shows to everyone.
const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

const jsonResponse = (body, init = {}) => NextResponse.json(body, { ...init, headers: CORS_HEADERS })

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const walletAddressParam = searchParams.get('wallet_address')

    const page = clampNumber(parseInt(searchParams.get('page'), 10), 1, 1000, 1)
    const limit = clampNumber(parseInt(searchParams.get('limit'), 10), 1, 100, 20)
    const offset = (page - 1) * limit
    const period = normalizePeriod(searchParams.get('period'))
    const sort = SORTS[searchParams.get('sort')] ? searchParams.get('sort') : 'score'
    const networkId = normalizeNetworkId(searchParams.get('network_id'))
    const since = getSinceDate(period)

    const snapshot = await getLeaderboardSnapshot({ period, sort, networkId, since })
    /* `movement=1` adds each row's rank a week ago; only the all-time score over every network keeps one */
    const past = searchParams.get('movement') === '1' && period === 'all' && sort === 'score' && !networkId ? pastRanks() : null
    const comparedTo = past ? new Date(past.asOf).toISOString() : null

    /* Handle execution branch when requesting single user leaderboard state vs paginated records list */
    if (walletAddressParam) {
      const target = walletAddressParam.toLowerCase()
      /* The old SQL match ran under utf8mb4_general_ci, so keep the lookup case-insensitive */
      const index = snapshot.rows.findIndex((row) => String(row.wallet_address).toLowerCase() === target)
      const leader = snapshot.rows[index]

      if (!leader) {
        return jsonResponse({ error: 'Wallet address profile score record not found on leaderboard' }, { status: 404 })
      }

      const held = await readHeldAchievementIds([leader.wallet_address]).catch(() => new Map())
      /* What the places either side hold, so a single row can say how far the next one is */
      const neighbour = (row) => (row && sort === 'score' ? { position: Number(row.global_rank), value: Number(row.score) } : null)

      return jsonResponse({
        success: true,
        data: withPreviousRank([withAchievements(serializeLeader(leader, leader.global_rank), held)], past)[0],
        nextPage: null,
        meta: {
          page: 1,
          count: 1,
          // How many wallets this ranking holds, so a single row can say "top 4%"
          total: snapshot.rows.length,
          ahead: neighbour(snapshot.rows[index - 1]),
          behind: neighbour(snapshot.rows[index + 1]),
          compared_to: comparedTo,
          hasMore: false,
          period,
          sort,
          network_id: networkId,
          stats: snapshot.stats,
          stats_24h: snapshot.stats_24h,
          networks: snapshot.networks,
        },
      })
    }

    const leaders = snapshot.rows.slice(offset, offset + limit)
    const hasMore = offset + limit < snapshot.rows.length
    // A ranking still answers if the achievements table is missing or unreachable
    const held = await readHeldAchievementIds(leaders.map((row) => row.wallet_address)).catch(() => new Map())

    return jsonResponse({
      success: true,
      data: withPreviousRank(leaders.map((row) => withAchievements(serializeLeader(row, row.global_rank), held)), past),
      nextPage: hasMore ? page + 1 : null,
      meta: {
        page,
        count: leaders.length,
        total: snapshot.rows.length,
        compared_to: comparedTo,
        hasMore,
        period,
        sort,
        network_id: networkId,
        stats: snapshot.stats,
        stats_24h: snapshot.stats_24h,
        networks: snapshot.networks,
      },
    })
  } catch (error) {
    console.error('[LEADERBOARD_ERROR]:', error.message)
    return jsonResponse(
      {
        success: false,
        error: 'Failed to fetch leaderboard query state',
        details: process.env.NODE_ENV === 'production' ? undefined : error.message,
      },
      { status: 500 },
    )
  }
}

/** A ranking row with the achievement ids its wallet holds, for the marks beside its name. */
function withAchievements(row, held) {
  return { ...row, achievements: held.get(String(row.wallet_address).toLowerCase()) ?? [] }
}

function clampNumber(value, min, max, fallback) {
  if (!Number.isFinite(value)) return fallback
  return Math.min(Math.max(value, min), max)
}
