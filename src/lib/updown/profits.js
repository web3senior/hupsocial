/**
 * @file lib/updown/profits.js
 * @description Up or Down profit standings, worked out from the chain. Server-only.
 *
 * Every BetPlaced log since HupUpDown 2.0.0 went live is read once and kept (later calls read only
 * the blocks since), each round those bets were in is read back with getRound, and a wallet's
 * profit is the contract's own payout math: its share of the pot after the fee, less what it
 * staked. Only settled rounds count; a refunded round gives everyone their stake back, so it adds
 * nothing either way. A round counts toward a period when it starts inside it.
 */
import { CONTRACTS } from '@/config/contracts'
import updownAbi from '@/abis/HupUpDown.json'
import { getServerPublicClient } from '@/lib/serverPublicClient'

const CHAIN_ID = 42
export const CONTRACT = CONTRACTS[`chain${CHAIN_ID}`]?.updown || null
// HupUpDown 2.0.0 went live on 2026-11-22; scanning from the start of that day misses nothing
const LIVE_SINCE_MS = Date.UTC(2026, 10, 22)
const SLOT_S = 12n
// Public LUKSO RPCs cap a log query at 1,000 blocks
const MAX_SPAN = 1_000n
const MIN_SPAN = 100n
const REFRESH_MS = 30_000
const ROUND_BATCH = 150
// Matches HupUpDown.RoundStatus
const SETTLED = 2
const REFUNDING = 3

export const PERIODS = { '1d': 86_400_000, '7d': 7 * 86_400_000, '30d': 30 * 86_400_000, all: null }

const store = globalThis.__hupUpdownProfits ?? { scannedTo: null, bets: new Map(), at: 0, pending: null }
// A final round (settled or refunding) never changes, so it is read once
const finalRounds = globalThis.__hupUpdownFinalRounds2 ?? new Map()
if (process.env.NODE_ENV !== 'production') {
  globalThis.__hupUpdownProfits = store
  globalThis.__hupUpdownFinalRounds2 = finalRounds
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

/** Every round the bets touch: from cache when final, the rest from one multicall per batch. */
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

/** Tops up the bet log to the chain head, at most every REFRESH_MS. */
async function loadBets() {
  if (store.scannedTo !== null && Date.now() - store.at < REFRESH_MS) return store
  if (store.pending) return store.pending

  store.pending = (async () => {
    const client = getServerPublicClient(CHAIN_ID)
    if (!client || !CONTRACT) throw new Error('Up or Down is not configured')
    const head = await client.getBlockNumber()
    let from = store.scannedTo === null ? null : store.scannedTo + 1n
    if (from === null) {
      const back = BigInt(Math.max(0, Math.floor((Date.now() - LIVE_SINCE_MS) / 1000))) / SLOT_S
      from = head > back ? head - back : 0n
    }
    if (from <= head) await readBets(client, from, head, store.bets)
    store.scannedTo = head
    store.at = Date.now()
    return store
  })()

  try {
    return await store.pending
  } finally {
    store.pending = null
  }
}

/**
 * The wallets that made the most from Up or Down over a period, most profit first.
 * @param {keyof PERIODS} period
 * @param {number} limit
 * @returns {Promise<{ period: string, standings: Array<{ rank: number, account: string, profit: string, volume: string, rounds: number, wins: number }> }>}
 */
export async function profitStandings(period, limit) {
  const { bets } = await loadBets()
  const client = getServerPublicClient(CHAIN_ID)
  const rounds = await readRounds(client, [...new Set([...bets.values()].map((bet) => `${bet.marketId}-${bet.epoch}`))])
  const sinceS = PERIODS[period] === null ? 0 : (Date.now() - PERIODS[period]) / 1000

  // Each wallet's stake on each side of each round
  const stakes = new Map()
  for (const bet of bets.values()) {
    const round = rounds.get(`${bet.marketId}-${bet.epoch}`)
    if (!round || Number(round.status) !== SETTLED || Number(round.startsAt) < sinceS) continue
    const key = `${bet.marketId}-${bet.epoch}-${bet.account}`
    const row = stakes.get(key) || { round, account: bet.account, up: 0n, down: 0n }
    if (bet.up) row.up += bet.amount
    else row.down += bet.amount
    stakes.set(key, row)
  }

  const wallets = new Map()
  for (const row of stakes.values()) {
    const { round } = row
    const total = round.upPool + round.downPool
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

  const standings = [...wallets.values()]
    .filter((wallet) => wallet.profit > 0n)
    .sort((a, b) => (b.profit > a.profit ? 1 : b.profit < a.profit ? -1 : b.volume > a.volume ? 1 : -1))
    .slice(0, limit)
    .map((wallet, index) => ({
      rank: index + 1,
      account: wallet.account,
      profit: wallet.profit.toString(),
      volume: wallet.volume.toString(),
      rounds: wallet.rounds,
      wins: wallet.wins,
    }))

  return { period, standings }
}
