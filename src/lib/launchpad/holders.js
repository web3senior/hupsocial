/**
 * @file lib/launchpad/holders.js
 * @description Who holds a coin, per chain, replayed from the token's own Transfer events. There is
 * no indexer for coins, so the holders route catches each chain up a slice at a time and keeps the
 * balances in launchpad_holder_balances. Mints and burns (the zero address) are skipped.
 *
 * Only blocks at or below the chain's `safe` head are read, so a reorg cannot leave a wrong balance.
 * Each (token, chain) row in launchpad_holder_sync is locked while its slice is applied, and a request that
 * finds it locked simply reads what is there: no block is ever counted twice.
 */

import { getAddress, getContractAddress, parseAbiItem, zeroAddress } from 'viem'
import { launchpadDb as pool } from '@/lib/launchpad/schema'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { publicClient } from '@/lib/launchpad/market'

const TRANSFER = parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)')
const DEAD = '0x000000000000000000000000000000000000dEaD'

// Blocks per eth_getLogs call, halved on refusal. Arbitrum and Arbitrum Orbit chains make four
// blocks a second, Monad about two and a half, BNB Chain about two, Base and Avalanche one every two, Ethereum one every
// twelve; the spans follow, and all stay well inside a fresh coin's log count. A chain missing here
// starts at 10,000 blocks.
const SPAN = {
  base: 20_000n,
  arb: 200_000n,
  ethereum: 5_000n,
  arbitrum: 200_000n,
  robinhood: 200_000n,
  bsc: 40_000n,
  avalanche: 20_000n,
  monad: 100_000n,
}
const MIN_SPAN = 500n
// Per request and chain; the rest waits for the next poll, so a cold start never stalls the page
const BUDGET_MS = 6_000

/**
 * The first block at or after `timestamp`. Public testnet RPCs prune old history, so the search
 * steps back from the head, doubling, until it passes the time, then bisects that recent window.
 */
async function blockAt(client, timestamp) {
  const head = await client.getBlockNumber()
  let back = 1_000n
  while (back < head && Number((await client.getBlock({ blockNumber: head - back })).timestamp) >= timestamp) back *= 2n
  let low = back < head ? head - back : 0n
  let high = head - back / 2n
  while (low < high) {
    const mid = (low + high) / 2n
    const block = await client.getBlock({ blockNumber: mid })
    if (Number(block.timestamp) < timestamp) low = mid + 1n
    else high = mid
  }
  return low
}

/**
 * Applies the next slices of one chain's Transfer events. Returns the block the balances stand at,
 * or null when another request holds the row or the chain could not be read.
 */
export async function syncChainHolders(token, chain) {
  const network = LAUNCH_CHAINS[chain.chainKey]
  if (!network || chain.status !== 'launched' || !chain.launchedAt) return null
  const client = publicClient(chain.chainKey)
  const chainId = network.chain.id

  // The first sync finds the launch block; the launch transaction mints the whole supply there
  try {
    const [existing] = await pool.query('SELECT next_block FROM launchpad_holder_sync WHERE token = ? AND chain_id = ?', [token, chainId])
    if (!existing.length) {
      const start = await blockAt(client, Math.floor(new Date(chain.launchedAt).getTime() / 1000) - 60)
      await pool.query('INSERT IGNORE INTO launchpad_holder_sync (token, chain_id, next_block) VALUES (?, ?, ?)', [token, chainId, start.toString()])
    }
  } catch (error) {
    console.error('[holders]', chain.chainKey, 'start:', error.shortMessage || error.message)
    return null
  }

  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    let rows
    try {
      ;[rows] = await connection.query('SELECT next_block FROM launchpad_holder_sync WHERE token = ? AND chain_id = ? FOR UPDATE NOWAIT', [token, chainId])
    } catch {
      // Another request is applying this chain right now
      await connection.rollback()
      return null
    }
    let next = BigInt(rows[0].next_block)
    const safe = (await client.getBlock({ blockTag: 'safe' })).number
    const started = Date.now()
    let span = SPAN[chain.chainKey] ?? 10_000n
    const deltas = new Map()

    while (next <= safe && Date.now() - started < BUDGET_MS) {
      const to = next + span - 1n < safe ? next + span - 1n : safe
      let logs
      try {
        logs = await client.getLogs({ address: token, event: TRANSFER, fromBlock: next, toBlock: to })
      } catch (error) {
        if (span <= MIN_SPAN) throw error
        span /= 2n
        continue
      }
      for (const { args } of logs) {
        if (args.from !== zeroAddress) deltas.set(args.from, (deltas.get(args.from) ?? 0n) - args.value)
        deltas.set(args.to, (deltas.get(args.to) ?? 0n) + args.value)
      }
      next = to + 1n
    }

    for (const [holder, delta] of deltas) {
      if (delta === 0n) continue
      await connection.query(
        'INSERT INTO launchpad_holder_balances (token, chain_id, holder, balance) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE balance = balance + VALUES(balance)',
        [token, chainId, getAddress(holder), delta.toString()],
      )
    }
    await connection.query('UPDATE launchpad_holder_sync SET next_block = ? WHERE token = ? AND chain_id = ?', [next.toString(), token, chainId])
    await connection.commit()
    return next - 1n
  } catch (error) {
    await connection.rollback().catch(() => {})
    console.error('[holders]', chain.chainKey, error.shortMessage || error.message)
    return null
  } finally {
    connection.release()
  }
}

/**
 * Contracts that hold supply without owning it: the burn and zero addresses, the factory and its
 * locker, the coin's CCIP pool, and each chain's Uniswap v4 PoolManager (the curve).
 */
export function infrastructure(launch) {
  // The locker is the factory's first CREATE; it can hold collected token fees
  const locker = launch.factory ? getContractAddress({ from: launch.factory, nonce: 1n }) : null
  const addresses = [zeroAddress, DEAD, launch.factory, locker, launch.ccipPool, ...Object.values(LAUNCH_CHAINS).map((chain) => chain.poolManager)]
  return new Set(addresses.filter(Boolean).map((address) => address.toLowerCase()))
}

/**
 * Ranked holders across chains, with each one's ETH in and out from recorded trades. `offset` and
 * `limit` page the ranking; the count, the creator's balance and the top ten's combined holdings
 * always describe the whole list, whichever page is asked for.
 */
export async function listHolders(launch, { limit = 50, offset = 0 } = {}) {
  const skip = infrastructure(launch)
  const [rows] = await pool.query('SELECT holder, chain_id, CAST(balance AS CHAR) AS balance FROM launchpad_holder_balances WHERE token = ? AND balance > 0', [launch.token])
  const [trades] = await pool.query('SELECT trader, side, eth_wei FROM launchpad_trades WHERE token = ?', [launch.token])

  const byHolder = new Map()
  for (const row of rows) {
    if (skip.has(row.holder.toLowerCase())) continue
    const key = Object.values(LAUNCH_CHAINS).find((chain) => chain.chain.id === Number(row.chain_id))?.key
    if (!key) continue
    const entry = byHolder.get(row.holder) ?? { holder: row.holder, balances: {}, total: 0n, ethIn: 0n, ethOut: 0n, trades: 0 }
    entry.balances[key] = BigInt(row.balance)
    entry.total += BigInt(row.balance)
    byHolder.set(row.holder, entry)
  }

  // The chain knows what someone holds, never what they paid: basis comes from trades recorded here
  for (const trade of trades) {
    const entry = byHolder.get(getAddress(trade.trader))
    if (!entry) continue
    entry.trades += 1
    if (trade.side === 'buy') entry.ethIn += BigInt(trade.eth_wei)
    else entry.ethOut += BigInt(trade.eth_wei)
  }

  const ranked = [...byHolder.values()].sort((a, b) => (a.total === b.total ? 0 : a.total > b.total ? -1 : 1))
  return {
    count: ranked.length,
    creatorBalance: (ranked.find((entry) => entry.holder.toLowerCase() === launch.creator.toLowerCase())?.total ?? 0n).toString(),
    topTenBalance: ranked.slice(0, 10).reduce((sum, entry) => sum + entry.total, 0n).toString(),
    offset,
    holders: ranked.slice(offset, offset + limit).map((entry) => ({
      holder: entry.holder,
      total: entry.total.toString(),
      balances: Object.fromEntries(Object.entries(entry.balances).map(([key, value]) => [key, value.toString()])),
      ethIn: entry.ethIn.toString(),
      ethOut: entry.ethOut.toString(),
      trades: entry.trades,
    })),
  }
}
