/**
 * @file lib/rankHistory.js
 * @description Where each wallet stood a week ago, for the leaderboard's up and down arrows. No
 * history is stored: last week's ranking is worked out again from only what had happened by then.
 * That is as heavy as the ranking itself, so it is done once a day, in the background — a request
 * gets the comparison already in hand, or none, and never waits for one. Server-only.
 */

import { readRankedRows } from '@/lib/leaderboard'

const DAY_MS = 24 * 3600 * 1000
export const RANK_HISTORY_DAYS = 7
// After a failed read, how long the next request leaves it alone
const RETRY_MS = 10 * 60_000

/** The moment ranks are compared with: the start of the UTC day a week ago, so it holds all day. */
export const comparisonTime = (now = Date.now()) => (Math.floor(now / DAY_MS) - RANK_HISTORY_DAYS) * DAY_MS

/**
 * Keeps the comparison for one ranking. The function it returns gives the one in hand and starts the
 * day's read when it is due; until that lands, yesterday's keeps being served.
 * @param {(asOf: number) => Promise<Map<string, number>>} read Every rank as it stood at `asOf`, by
 *   lowercase wallet.
 * @returns {(now?: number) => {asOf: number, ranks: Map<string, number>}|null}
 */
export function keepPastRanks(read) {
  let inHand = null
  let pending = null
  let retryAt = 0

  return (now = Date.now()) => {
    const asOf = comparisonTime(now)
    if (inHand?.asOf !== asOf && !pending && now >= retryAt) {
      pending = read(asOf)
        .then((ranks) => {
          inHand = { asOf, ranks }
        })
        .catch((error) => {
          retryAt = Date.now() + RETRY_MS
          console.error('[RANK_HISTORY_ERROR]:', error.message)
        })
        .finally(() => {
          pending = null
        })
    }
    return inHand
  }
}

/** The leaderboard's ranks a week ago, or null while there are none to compare with. */
export const pastRanks = keepPastRanks(async (asOf) => {
  const rows = await readRankedRows({ until: new Date(asOf).toISOString().slice(0, 19).replace('T', ' ') })
  return new Map(rows.map((row) => [String(row.wallet_address).toLowerCase(), Number(row.global_rank)]))
})

/**
 * Ranking rows with the rank each held then as `previous_rank`: null for a wallet that had none,
 * and left off altogether when there is nothing to compare with.
 */
export const withPreviousRank = (rows, past) =>
  past ? rows.map((row) => ({ ...row, previous_rank: past.ranks.get(String(row.wallet_address).toLowerCase()) ?? null })) : rows
