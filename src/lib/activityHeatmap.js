/**
 * @file lib/activityHeatmap.js
 * @description One wallet's onchain social activity over the last year, day by day, for the
 * profile heatmap: posts, comments and reposts it made, and likes it gave, each day also split by
 * the network it happened on. Days are UTC calendar days. Deleted posts and likes since taken back
 * are left out. Cached per wallet. Server-only.
 */

import { getAddress } from 'viem'
import pool from '@/lib/db'
import { isEvmAddress } from '@/lib/address'

const CACHE_TTL_MS = 5 * 60_000
const CACHE_MAX_ENTRIES = 1000
const WEEKS = 53
const DAY_MS = 24 * 3600 * 1000

const cache = new Map()

/** A Date's UTC calendar day as 'YYYY-MM-DD'. */
const isoDay = (date) => date.toISOString().slice(0, 10)

/**
 * The window shown: from the Sunday 52 weeks before this week's Sunday, through today (UTC), so
 * the grid is whole weeks with the current one still filling in.
 */
function readWindow(now = new Date()) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const from = new Date(today.getTime() - (today.getUTCDay() + (WEEKS - 1) * 7) * DAY_MS)
  return { from: isoDay(from), to: isoDay(today) }
}

/**
 * Every spelling a wallet may be stored under. `post_likes.liker_address` is case-sensitive
 * (ascii_bin) and holds checksummed addresses, so a lowercase lookup alone would miss them.
 */
function addressForms(address) {
  if (!isEvmAddress(address)) return [address]
  return [...new Set([getAddress(address.toLowerCase()), address.toLowerCase()])]
}

/** The current run of active days ending today (or yesterday, before today's first action), and the longest. */
function readStreaks(activeDays, to) {
  let longest = 0
  let run = 0
  let previous = null
  for (const day of [...activeDays].sort()) {
    const time = Date.parse(`${day}T00:00:00Z`)
    run = previous !== null && time - previous === DAY_MS ? run + 1 : 1
    longest = Math.max(longest, run)
    previous = time
  }

  let current = 0
  let cursor = Date.parse(`${to}T00:00:00Z`)
  if (!activeDays.has(to)) cursor -= DAY_MS
  while (activeDays.has(isoDay(new Date(cursor)))) {
    current += 1
    cursor -= DAY_MS
  }
  return { current, longest }
}

async function computeHeatmap(address) {
  const { from, to } = readWindow()
  const forms = addressForms(address)
  const since = `${from} 00:00:00`

  const [[postRows], [likeRows]] = await Promise.all([
    pool.query(
      `SELECT DATE(created_at) AS day, network_id,
         SUM(CASE WHEN is_repost IS NULL AND is_comment IS NULL THEN 1 ELSE 0 END) AS posts,
         SUM(CASE WHEN is_repost IS NULL AND is_comment IS NOT NULL THEN 1 ELSE 0 END) AS comments,
         SUM(CASE WHEN is_repost IS NOT NULL THEN 1 ELSE 0 END) AS reposts
       FROM posts
       WHERE wallet_address IN (?) AND is_deleted = 0 AND created_at >= ?
       GROUP BY day, network_id`,
      [forms, since]
    ),
    pool.query(
      `SELECT DATE(liked_at) AS day, network_id, COUNT(*) AS likes
       FROM post_likes
       WHERE liker_address IN (?) AND is_active = 1 AND liked_at >= ?
       GROUP BY day, network_id`,
      [forms, since]
    ),
  ])

  const days = new Map()
  const entry = (day) => {
    const key = String(day)
    if (!days.has(key)) days.set(key, { date: key, posts: 0, comments: 0, reposts: 0, likes: 0, networks: {} })
    return days.get(key)
  }
  // `networks` is the day's action count on each network id, which the grid colours the day by
  const addNetwork = (item, networkId, count) => {
    item.networks[networkId] = (item.networks[networkId] ?? 0) + count
  }
  for (const row of postRows) {
    const item = entry(row.day)
    item.posts += Number(row.posts)
    item.comments += Number(row.comments)
    item.reposts += Number(row.reposts)
    addNetwork(item, Number(row.network_id), Number(row.posts) + Number(row.comments) + Number(row.reposts))
  }
  for (const row of likeRows) {
    const item = entry(row.day)
    item.likes += Number(row.likes)
    addNetwork(item, Number(row.network_id), Number(row.likes))
  }

  // A clock running slightly ahead could stamp a row past today; the grid has no cell for it
  const list = [...days.values()].filter((item) => item.date >= from && item.date <= to).sort((a, b) => a.date.localeCompare(b.date))
  const totals = list.reduce(
    (sum, item) => ({
      posts: sum.posts + item.posts,
      comments: sum.comments + item.comments,
      reposts: sum.reposts + item.reposts,
      likes: sum.likes + item.likes,
    }),
    { posts: 0, comments: 0, reposts: 0, likes: 0 }
  )

  return {
    from,
    to,
    days: list,
    totals,
    streak: readStreaks(new Set(list.map((item) => item.date)), to),
  }
}

/**
 * The heatmap for one wallet: `{ from, to, days, totals, streak }`, where `days` lists only days
 * with activity, each `{ date, posts, comments, reposts, likes, networks: { [networkId]: count } }`. Recomputed at most once per
 * CACHE_TTL_MS per wallet.
 * @param {string} address An EVM or Solana wallet address.
 */
export async function getActivityHeatmap(address) {
  const key = isEvmAddress(address) ? address.toLowerCase() : address
  const cached = cache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.value

  const value = await computeHeatmap(address)
  cache.delete(key)
  cache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS })
  // A Map iterates in insertion order, so the first key is the stalest
  if (cache.size > CACHE_MAX_ENTRIES) cache.delete(cache.keys().next().value)
  return value
}
