/**
 * @file lib/updown/leaderboard.js
 * @description The Up or Down monthly pot, worked out from the chain. Server-only.
 *
 * Every BetPlaced log of the month is read from HupUpDown, each round those bets were in is read back
 * with getRound, and every wallet's profit is the contract's own payout math: its share of the pot
 * after the fee, less what it staked. Only settled rounds count; a refunded round pays everyone back
 * and takes no fee, so it adds nothing to the pot or to anyone's score.
 *
 * A round belongs to the month it starts in. Blocks are found by estimate (LUKSO slots are 12
 * seconds, and missed slots only make the estimate reach earlier), and the epoch of each bet decides
 * which month it lands in, so the scan can safely read a little more than the month.
 *
 * Payouts are recorded in updown_monthly_payouts, one row per month and rank.
 */
import pool from '@/lib/db'
import { CONTRACTS } from '@/config/contracts'
import updownAbi from '@/abis/HupUpDown.json'
import { getServerPublicClient } from '@/lib/serverPublicClient'
import { MIN_ROUNDS, POT_SHARE_BPS, PRIZE_SPLIT, monthBounds, monthKey } from '@/config/updownPot'

const CHAIN_ID = 42
export const CONTRACT = CONTRACTS[`chain${CHAIN_ID}`]?.updown || null
const SLOT_S = 12n
// Extra blocks read past the month's estimated end, for slots the estimate counted that never came
const END_MARGIN_BLOCKS = 3_000n
const MAX_SPAN = 10_000n
const MIN_SPAN = 500n
// The current month is read again at most this often; past months once, then kept
const REFRESH_MS = 30_000
const ROUND_BATCH = 150
// Matches HupUpDown.RoundStatus
const SETTLED = 2
const REFUNDING = 3

const globalForPot = globalThis
// month key -> { scannedTo, bets: Map, rounds: Map, at, pending }
const months = globalForPot.__hupUpdownPotMonths ?? new Map()
// `${marketId}-${epoch}` -> final round (settled or refunding); a final round never changes
const finalRounds = globalForPot.__hupUpdownFinalRounds ?? new Map()
if (process.env.NODE_ENV !== 'production') {
  globalForPot.__hupUpdownPotMonths = months
  globalForPot.__hupUpdownFinalRounds = finalRounds
}

/** Reads BetPlaced logs from `from` to `to`, halving the span when the RPC refuses a range. */
async function readBets(client, from, to, into) {
  let next = from
  let span = MAX_SPAN
  while (next <= to) {
    const end = next + span - 1n < to ? next + span - 1n : to
    let logs
    try {
      logs = await client.getContractEvents({ address: CONTRACT, abi: updownAbi, eventName: 'BetPlaced', fromBlock: next, toBlock: end })
    } catch (error) {
      if (span <= MIN_SPAN) throw error
      span /= 2n
      continue
    }
    for (const log of logs) {
      into.set(`${log.transactionHash}-${log.logIndex}`, {
        marketId: Number(log.args.marketId),
        epoch: Number(log.args.epoch),
        account: log.args.account.toLowerCase(),
        up: log.args.up,
        amount: log.args.amount,
      })
    }
    next = end + 1n
  }
}

/** Every round the bets touch, from cache when final, the rest from one multicall per batch. */
async function readRounds(client, keys) {
  const rounds = new Map()
  const missing = []
  for (const key of keys) {
    if (finalRounds.has(key)) rounds.set(key, finalRounds.get(key))
    else missing.push(key)
  }
  for (let i = 0; i < missing.length; i += ROUND_BATCH) {
    const batch = missing.slice(i, i + ROUND_BATCH)
    const results = await client.multicall({
      allowFailure: true,
      contracts: batch.map((key) => {
        const [marketId, epoch] = key.split('-')
        return { address: CONTRACT, abi: updownAbi, functionName: 'getRound', args: [BigInt(marketId), BigInt(epoch)] }
      }),
    })
    results.forEach((result, index) => {
      if (result.status !== 'success') return
      const round = result.result
      rounds.set(batch[index], round)
      const status = Number(round.status)
      if (status === SETTLED || status === REFUNDING) finalRounds.set(batch[index], round)
    })
  }
  return rounds
}

/** Loads (or tops up) one month's bets and their rounds. */
async function loadMonth(startMs) {
  const key = monthKey(startMs)
  const cached = months.get(key)
  const { end } = monthBounds(startMs)
  const closed = Date.now() >= end
  if (cached && (cached.complete || Date.now() - cached.at < REFRESH_MS)) return cached
  if (cached?.pending) return cached.pending

  const pending = (async () => {
    const client = getServerPublicClient(CHAIN_ID)
    if (!client || !CONTRACT) throw new Error('Up or Down is not configured')
    const head = await client.getBlockNumber()
    const nowS = BigInt(Math.floor(Date.now() / 1000))
    const blocksBack = (ms) => {
      const seconds = nowS - BigInt(Math.floor(ms / 1000))
      return seconds > 0n ? seconds / SLOT_S : 0n
    }
    const startBlock = head > blocksBack(startMs) ? head - blocksBack(startMs) : 0n
    const endEstimate = head - blocksBack(end) + END_MARGIN_BLOCKS
    const lastBlock = closed ? (endEstimate < head ? endEstimate : head) : head

    const bets = cached?.bets ?? new Map()
    const from = cached ? cached.scannedTo + 1n : startBlock
    if (from <= lastBlock) await readBets(client, from, lastBlock, bets)

    // Every round the scanned bets were in; monthlyStandings keeps only the ones starting this month
    const roundKeys = [...new Set([...bets.values()].map((bet) => `${bet.marketId}-${bet.epoch}`))]
    const rounds = await readRounds(client, roundKeys)

    const entry = { scannedTo: lastBlock, bets, rounds, at: Date.now(), complete: closed && lastBlock < head, pending: null }
    months.set(key, entry)
    return entry
  })()

  months.set(key, { ...(cached || {}), pending })
  try {
    return await pending
  } catch (error) {
    if (cached) months.set(key, { ...cached, pending: null })
    else months.delete(key)
    throw error
  }
}

/**
 * The month's pot and standings.
 * @param {number} startMs 00:00 UTC on the 1st of the month.
 * @returns {Promise<{ month: string, start: number, end: number, closed: boolean, pot: string, rounds: number,
 *   standings: Array<{ rank: number|null, account: string, profit: string, volume: string, rounds: number, wins: number, prize: string|null }> }>}
 */
export async function monthlyStandings(startMs) {
  const { start, end } = monthBounds(startMs)
  const data = await loadMonth(start)
  const startS = start / 1000
  const endS = end / 1000

  // Each wallet's stake on each side of each round, for rounds starting inside the month
  const stakes = new Map()
  for (const bet of data.bets.values()) {
    const round = data.rounds.get(`${bet.marketId}-${bet.epoch}`)
    if (!round) continue
    const startsAt = Number(round.startsAt)
    if (startsAt < startS || startsAt >= endS) continue
    const key = `${bet.marketId}-${bet.epoch}-${bet.account}`
    const row = stakes.get(key) || { round, account: bet.account, up: 0n, down: 0n }
    if (bet.up) row.up += bet.amount
    else row.down += bet.amount
    stakes.set(key, row)
  }

  let pot = 0n
  const settledRounds = new Set()
  const wallets = new Map()
  for (const [key, row] of stakes) {
    const round = row.round
    if (Number(round.status) !== SETTLED) continue
    const roundKey = key.split('-').slice(0, 2).join('-')
    const total = round.upPool + round.downPool
    if (!settledRounds.has(roundKey)) {
      settledRounds.add(roundKey)
      pot += (total * BigInt(POT_SHARE_BPS)) / 10_000n
    }
    const upWon = round.closePrice >= round.openPrice
    const distributable = total - (total * round.feeBps) / 10_000n
    const winning = upWon ? row.up : row.down
    const winPool = upWon ? round.upPool : round.downPool
    const staked = row.up + row.down
    const paid = winning > 0n && winPool > 0n ? (winning * distributable) / winPool : 0n

    const wallet = wallets.get(row.account) || { account: row.account, profit: 0n, volume: 0n, rounds: 0, wins: 0 }
    wallet.profit += paid - staked
    wallet.volume += staked
    wallet.rounds += 1
    if (paid > staked) wallet.wins += 1
    wallets.set(row.account, wallet)
  }

  const ordered = [...wallets.values()].sort((a, b) => (b.profit > a.profit ? 1 : b.profit < a.profit ? -1 : b.volume > a.volume ? 1 : -1))
  let place = 0
  const standings = ordered.map((wallet) => {
    const eligible = wallet.rounds >= MIN_ROUNDS && wallet.profit > 0n
    const rank = eligible ? ++place : null
    const share = rank && rank <= PRIZE_SPLIT.length ? PRIZE_SPLIT[rank - 1] : 0
    return {
      rank,
      account: wallet.account,
      profit: wallet.profit.toString(),
      volume: wallet.volume.toString(),
      rounds: wallet.rounds,
      wins: wallet.wins,
      prize: share ? ((pot * BigInt(share)) / 100n).toString() : null,
    }
  })

  return { month: monthKey(start), start, end, closed: Date.now() >= end, pot: pot.toString(), rounds: settledRounds.size, standings }
}

// --- Payouts ---

let ready = null
function ensureTable() {
  if (!ready) {
    ready = pool
      .query(
        `CREATE TABLE IF NOT EXISTS updown_monthly_payouts (
          month      CHAR(7)         NOT NULL,
          \`rank\`     TINYINT UNSIGNED NOT NULL,
          account    VARCHAR(42)     NOT NULL,
          amount     DECIMAL(65,0)   NOT NULL,
          tx_hash    VARCHAR(66)     NOT NULL,
          paid_at    DATETIME(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
          PRIMARY KEY (month, \`rank\`),
          UNIQUE KEY uq_updown_monthly_payouts_tx (tx_hash)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
      )
      .catch((error) => {
        ready = null
        throw error
      })
  }
  return ready
}

/** The payouts recorded for a month, by rank. */
export async function monthPayouts(month) {
  await ensureTable()
  const [rows] = await pool.query('SELECT `rank`, account, amount, tx_hash, paid_at FROM updown_monthly_payouts WHERE month = ? ORDER BY `rank`', [month])
  return rows.map((row) => ({ rank: Number(row.rank), account: row.account, amount: String(row.amount), txHash: row.tx_hash, paidAt: new Date(row.paid_at).getTime() }))
}

/** Records one prize as paid. Throws on a duplicate rank or transaction. */
export async function recordPayout({ month, rank, account, amount, txHash }) {
  await ensureTable()
  await pool.query('INSERT INTO updown_monthly_payouts (month, `rank`, account, amount, tx_hash) VALUES (?, ?, ?, ?, ?)', [month, rank, account.toLowerCase(), amount, txHash.toLowerCase()])
}

/** Whether a transaction landed and succeeded on LUKSO. */
export async function txSucceeded(txHash) {
  const client = getServerPublicClient(CHAIN_ID)
  if (!client) return false
  try {
    const receipt = await client.getTransactionReceipt({ hash: txHash })
    return receipt.status === 'success'
  } catch {
    return false
  }
}
