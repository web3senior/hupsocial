/**
 * @file lib/updown/profits.js
 * @description Up or Down bets read from the chain: the profit standings and the bets themselves
 * for the /activity stream. Server-only.
 *
 * Every BetPlaced log since HupUpDown 2.0.0 went live is read once and kept (later calls read only
 * the blocks since), each round those bets were in is read back with getRound, and a wallet's
 * profit is the contract's own payout math: its share of the pot after the fee, less what it
 * staked. Only settled rounds count; a refunded round gives everyone their stake back, so it adds
 * nothing either way. A round counts toward a period when it starts inside it.
 */
import { hexToString } from 'viem'
import { CONTRACTS } from '@/config/contracts'
import { coinInfo } from '@/config/updownCoins'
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
// A block's time and a market's coin and length never change either
const blockTimes = globalThis.__hupUpdownBlockTimes ?? new Map()
const marketInfo = globalThis.__hupUpdownMarketInfo ?? new Map()
if (process.env.NODE_ENV !== 'production') {
  globalThis.__hupUpdownProfits = store
  globalThis.__hupUpdownFinalRounds2 = finalRounds
  globalThis.__hupUpdownBlockTimes = blockTimes
  globalThis.__hupUpdownMarketInfo = marketInfo
}

// Log windows read at once on a cold start, and block headers fetched at once
const PARALLEL_WINDOWS = 4
const PARALLEL_BLOCKS = 8

/** Reads BetPlaced logs from `from` to `to` in parallel windows of MAX_SPAN blocks. */
async function readBets(client, from, to, into) {
  const windows = []
  for (let start = from; start <= to; start += MAX_SPAN) windows.push([start, start + MAX_SPAN - 1n < to ? start + MAX_SPAN - 1n : to])
  for (let i = 0; i < windows.length; i += PARALLEL_WINDOWS) {
    await Promise.all(windows.slice(i, i + PARALLEL_WINDOWS).map(([start, end]) => readRange(client, start, end, into)))
  }
}

/** Reads BetPlaced logs from `from` to `to`, halving the span when the RPC refuses a range. */
async function readRange(client, from, to, into) {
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
        txHash: log.transactionHash,
        logIndex: Number(log.logIndex),
        block: log.blockNumber,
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

/**
 * The bet log, topped up to the chain head at most every REFRESH_MS. Once it has been read, a stale
 * log is still answered at once while the top-up runs in the background (stale-while-revalidate),
 * so only the very first read after a restart waits on the chain.
 */
async function loadBets() {
  if (store.scannedTo !== null && Date.now() - store.at < REFRESH_MS) return store
  const run = store.pending ?? refreshBets()
  if (store.scannedTo !== null) {
    run.catch((error) => console.error('[UPDOWN_BETS_REFRESH]:', error.message))
    return store
  }
  return run
}

/** One top-up of the bet log; concurrent callers share it. */
function refreshBets() {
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
  })().finally(() => {
    store.pending = null
  })
  return store.pending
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

/** "1w", "1mo", "5m": a market's round length, short. */
const lengthLabel = (seconds) =>
  seconds === 2_592_000 ? '1mo' : seconds % 604_800 === 0 ? `${seconds / 604_800}w` : seconds % 86_400 === 0 ? `${seconds / 86_400}d` : seconds % 3600 === 0 ? `${seconds / 3600}h` : `${seconds / 60}m`

/** "Bitcoin Up or Down 1w" for each market id, read once per market. */
async function marketTitles(client, ids) {
  const missing = ids.filter((id) => !marketInfo.has(id))
  if (missing.length) {
    const results = await client.multicall({
      allowFailure: true,
      contracts: missing.map((id) => ({ address: CONTRACT, abi: updownAbi, functionName: 'getMarket', args: [BigInt(id)] })),
    })
    results.forEach((result, index) => {
      if (result.status !== 'success') return
      const symbol = hexToString(result.result.symbol, { size: 32 })
      marketInfo.set(missing[index], `${coinInfo(symbol).name} Up or Down ${lengthLabel(Number(result.result.duration))}`)
    })
  }
  return marketInfo
}

/** Exact unix seconds for each block, read once per block. */
async function timesOf(client, blocks) {
  const missing = [...new Set(blocks.filter((block) => !blockTimes.has(block)))]
  for (let i = 0; i < missing.length; i += PARALLEL_BLOCKS) {
    await Promise.all(
      missing.slice(i, i + PARALLEL_BLOCKS).map(async (block) => {
        const header = await client.getBlock({ blockNumber: block })
        blockTimes.set(block, Number(header.timestamp))
      })
    )
  }
  return blockTimes
}

/**
 * Up or Down bets as /activity rows (kind "bet", the same shape the activity route serializes),
 * newest first: up to `limit` placed before `before` (unix seconds), or the newest when null.
 */
export async function upDownActivity({ before, limit }) {
  if (!CONTRACT) return []
  const { bets } = await loadBets()
  const client = getServerPublicClient(CHAIN_ID)
  // Newest first by block, then by position in the block; only the page's worth gets a timestamp
  const ordered = [...bets.values()].sort((a, b) => (b.block !== a.block ? (b.block > a.block ? 1 : -1) : b.logIndex - a.logIndex))
  // The newest page's block times in one parallel round, then walk on (times only fall as the
  // list goes on), reading any further block's time once, until the page is full
  await timesOf(client, ordered.slice(0, limit * 2).map((bet) => bet.block))
  const page = []
  for (const bet of ordered) {
    if (page.length >= limit) break
    const times = await timesOf(client, [bet.block])
    if (before === null || times.get(bet.block) < before) page.push(bet)
  }
  const titles = await marketTitles(client, [...new Set(page.map((bet) => bet.marketId))])

  return page.map((bet) => ({
    kind: 'bet',
    actor: bet.account,
    subject: null,
    network_id: CHAIN_ID,
    entity_type: 'updown_market',
    entity_id: String(bet.marketId),
    ts: blockTimes.get(bet.block),
    uid: `updown:${bet.txHash}-${bet.logIndex}`,
    block_number: Number(bet.block),
    tx_hash: bet.txHash,
    log_index: bet.logIndex,
    meta: { side: bet.up ? 'up' : 'down', title: titles.get(bet.marketId) || 'Up or Down', amount: bet.amount.toString(), symbol: 'LYX', decimals: 18 },
  }))
}

/**
 * Every bet on one market since HupUpDown 2.0.0 went live, newest first, up to `limit`, for the
 * market page's Activity, Top bettors and Positions. The page itself only tails the chain for the
 * last few hours, which leaves a weekly or monthly market looking empty.
 * @param {number} marketId
 * @param {number} limit
 * @returns {Promise<Array<{ txHash: string, logIndex: number, block: string, epoch: number, account: string, up: boolean, amount: string, ts: number }>>}
 */
export async function marketBets(marketId, limit) {
  if (!CONTRACT) return []
  const { bets } = await loadBets()
  const client = getServerPublicClient(CHAIN_ID)
  const page = [...bets.values()]
    .filter((bet) => bet.marketId === marketId)
    .sort((a, b) => (b.block !== a.block ? (b.block > a.block ? 1 : -1) : b.logIndex - a.logIndex))
    .slice(0, limit)
  const times = await timesOf(client, page.map((bet) => bet.block))

  return page.map((bet) => ({
    txHash: bet.txHash,
    logIndex: bet.logIndex,
    block: bet.block.toString(),
    epoch: bet.epoch,
    account: bet.account,
    up: bet.up,
    amount: bet.amount.toString(),
    ts: times.get(bet.block),
  }))
}
