'use client'

import { useEffect, useState } from 'react'
import { usePublicClient } from 'wagmi'
import updownAbi from '@/abis/HupUpDown.json'

// LUKSO makes a block every 12 seconds: 900 blocks is the last three hours, well inside what public
// RPCs serve in one filtered getLogs call. Anything older comes from the server's bet log.
const LOOKBACK_BLOCKS = 900n
const REFRESH_MS = 6_000
const BLOCK_SECONDS = 12n
const EMPTY = []

/** Newest first: by block, then by position in the block. */
const newestFirst = (a, b) => (b.block !== a.block ? (b.block > a.block ? 1 : -1) : b.logIndex - a.logIndex)

/** The server's full history for one market (/api/v1/updown/<id>/bets), in the hook's row shape. */
async function readHistory(marketId) {
  const response = await fetch(`/api/v1/updown/${marketId}/bets`, { cache: 'no-store' })
  const json = await response.json()
  if (!json?.success) throw new Error(json?.error || 'Bet history failed')
  return json.data.bets.map((bet) => ({
    key: `${bet.txHash}-${bet.logIndex}`,
    marketId,
    epoch: bet.epoch,
    account: bet.account,
    up: bet.up,
    amount: BigInt(bet.amount),
    block: BigInt(bet.block),
    logIndex: bet.logIndex,
    txHash: bet.txHash,
    at: bet.ts * 1000,
  }))
}

/**
 * Every bet on one market, newest first: the server's history since HupUpDown 2.0.0 went live
 * (one market only), with the last few hours tailed live from HupUpDown's BetPlaced events on top
 * (filtered by the indexed market id, or every market with marketId 'all'). A bet in both shows once.
 * @param {{ address: string|null, chainId: number, marketId: number|'all'|null }} options
 * @returns {Array<{ key: string, marketId: number, epoch: number, account: string, up: boolean, amount: bigint, block: bigint, logIndex: number, txHash: string, at: number }>}
 *   newest first; `at` is unix ms (exact from the server, estimated from the slot for the live tail)
 */
export default function useMarketBets({ address, chainId, marketId }) {
  const client = usePublicClient({ chainId })
  const [feed, setFeed] = useState({ marketId: null, bets: [] })

  useEffect(() => {
    if (!client || !address || !marketId) return undefined
    let stopped = false
    let fromBlock = null
    const byKey = new Map()

    const publish = () => {
      if (stopped) return
      setFeed({ marketId, bets: [...byKey.values()].sort(newestFirst) })
    }

    // History arrives once; a chain row already there keeps its exact server time
    if (marketId !== 'all') {
      readHistory(marketId)
        .then((rows) => {
          for (const row of rows) byKey.set(row.key, row)
          publish()
        })
        .catch(() => {
          // Without history the live tail still shows the last few hours
        })
    }

    const tick = async () => {
      try {
        const headBlock = await client.getBlock()
        const head = headBlock.number
        const start = fromBlock ?? (head > LOOKBACK_BLOCKS ? head - LOOKBACK_BLOCKS : 0n)
        if (start > head) return
        const logs = await client.getContractEvents({
          address,
          abi: updownAbi,
          eventName: 'BetPlaced',
          args: marketId === 'all' ? undefined : { marketId: BigInt(marketId) },
          fromBlock: start,
          toBlock: head,
        })
        if (stopped) return
        fromBlock = head + 1n
        let added = false
        for (const log of logs) {
          const key = `${log.transactionHash}-${log.logIndex}`
          if (byKey.has(key)) continue
          added = true
          byKey.set(key, {
            key,
            marketId: Number(log.args.marketId),
            epoch: Number(log.args.epoch),
            account: log.args.account,
            up: log.args.up,
            amount: log.args.amount,
            block: log.blockNumber,
            logIndex: Number(log.logIndex),
            txHash: log.transactionHash,
            // Close enough for "2m ago" without fetching every block: LUKSO slots are 12 seconds
            at: Number(headBlock.timestamp - (head - log.blockNumber) * BLOCK_SECONDS) * 1000,
          })
        }
        if (added) publish()
      } catch {
        // A refused or slow RPC call just waits for the next tick
      }
    }

    tick()
    const id = setInterval(tick, REFRESH_MS)
    return () => {
      stopped = true
      clearInterval(id)
    }
  }, [client, address, marketId])

  return feed.marketId === marketId ? feed.bets : EMPTY
}
