/**
 * @file lib/achievementProgress.js
 * @description How far one wallet is toward the counted achievements it does not hold yet, for the
 * /achievements page. It counts what lib/achievementRules.js counts, against the thresholds saved in
 * admin, but only for this wallet, so it is a few narrow reads instead of a rule run. The rules
 * still decide who earns what; a full count here simply means the next run will award it. Server-only.
 */

import pool from '@/lib/db'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { hasTable } from '@/lib/schema'
import { readAchievementCatalog } from '@/lib/achievementCatalog'

const count = async (sql, params) => {
  const [[row]] = await pool.execute(sql, params)
  return Number(row?.n ?? 0)
}

const tipsSent = (wallet) => count('SELECT COUNT(*) AS n FROM tips WHERE tipper = ?', [wallet])

// Different people, counted once each; tipping yourself is left out, as in the rule
const peopleWhoTipped = (wallet) =>
  count('SELECT COUNT(DISTINCT LOWER(tipper)) AS n FROM tips WHERE creator = ? AND tipper IS NOT NULL AND LOWER(tipper) <> ?', [wallet, wallet])

/* Everyone who has posted or liked, lowercase: the followers that count. Likes are stored under
   checksummed addresses and follows under lowercase ones, so no index can join the two; they are
   matched here instead, against one list kept for a few minutes. */
const QUALIFIED_TTL_MS = 5 * 60_000
let qualified = null

function readQualifiedWallets() {
  if (qualified && qualified.expiresAt > Date.now()) return qualified.wallets
  const wallets = pool
    .query(
      `SELECT DISTINCT LOWER(wallet_address) AS wallet FROM posts WHERE wallet_address IS NOT NULL
       UNION ALL
       SELECT DISTINCT LOWER(liker_address) AS wallet FROM post_likes WHERE liker_address IS NOT NULL`,
    )
    .then(([rows]) => new Set(rows.map((row) => row.wallet)))
  qualified = { wallets, expiresAt: Date.now() + QUALIFIED_TTL_MS }
  // A failed read is not kept: the next request asks again
  wallets.catch(() => {
    qualified = null
  })
  return wallets
}

async function qualifiedFollowers(wallet) {
  const [active, [followers]] = await Promise.all([
    readQualifiedWallets(),
    pool.execute('SELECT DISTINCT LOWER(follower_address) AS wallet FROM follows WHERE followed_address = ? AND is_following = 1', [wallet]),
  ])
  return followers.filter((row) => active.has(row.wallet)).length
}

// Whole days since the first post or comment; none yet reads as 0
const daysPosting = (wallet) =>
  count('SELECT COALESCE(TIMESTAMPDIFF(DAY, MIN(created_at), NOW()), 0) AS n FROM posts WHERE wallet_address = ? AND is_repost IS NULL', [wallet])

/**
 * What each counted achievement asks for. A step's `unit` is a key the page puts into words.
 * `followers` is shared by two of them, so it is read once.
 */
const STEPS = {
  generous: [{ unit: 'tips', read: tipsSent, target: 'threshold' }],
  'rising-voice': [{ unit: 'followers', read: qualifiedFollowers, target: 'threshold' }],
  'community-backed': [{ unit: 'people', read: peopleWhoTipped, target: 'threshold' }],
  trusted: [
    { unit: 'days', read: daysPosting, target: 'minDays' },
    { unit: 'followers', read: qualifiedFollowers, target: 'minFollowers' },
  ],
}

/**
 * @param {string} address
 * @param {string[]} [heldIds] Achievements the wallet already has; they are not counted again.
 * @returns {Promise<Object<string, Array<{unit: string, value: number, target: number}>>>} By
 *   achievement id, each value capped at its target.
 */
export async function readAchievementProgress(address, heldIds = []) {
  const wallet = normalizeAddress(address)
  if (!isEvmAddress(wallet) || !(await hasTable('tips')) || !(await hasTable('follows'))) return {}

  const held = new Set(heldIds)
  const open = (await readAchievementCatalog()).filter((item) => STEPS[item.id] && !held.has(item.id) && item.listed !== false)
  const reads = new Map()
  const valueOf = (read) => {
    if (!reads.has(read)) reads.set(read, read(wallet))
    return reads.get(read)
  }

  const entries = await Promise.all(
    open.map(async (item) => [
      item.id,
      await Promise.all(
        STEPS[item.id].map(async ({ unit, read, target }) => ({ unit, value: Math.min(await valueOf(read), item[target]), target: item[target] })),
      ),
    ]),
  )
  return Object.fromEntries(entries)
}
