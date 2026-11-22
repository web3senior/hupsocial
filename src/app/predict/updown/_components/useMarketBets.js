'use client'

import { useEffect, useState } from 'react'
import { usePublicClient } from 'wagmi'
import updownAbi from '@/abis/HupUpDown.json'

// LUKSO makes a block every 12 seconds: 900 blocks is the last three hours, enough for every round
// the page can show, and well inside what public RPCs serve in one filtered getLogs call
const LOOKBACK_BLOCKS = 900n
const REFRESH_MS = 6_000
const BLOCK_SECONDS = 12n
const EMPTY = []

/**
 * Every bet on one market in the last few hours, read from HupUpDown's BetPlaced events (filtered
 * by the indexed market id, so the call stays small), or on every market with marketId 'all'. There is no indexer behind this: the first
 * read covers the lookback, later reads only the blocks since.
 * @param {{ address: string|null, chainId: number, marketId: number|'all'|null }} options
 * @returns {Array<{ key: string, marketId: number, epoch: number, account: string, up: boolean, amount: bigint, block: bigint, txHash: string, at: number }>}
 *   newest first; `at` is an estimated unix ms
 */
export default function useMarketBets({ address, chainId, marketId }) {
  const client = usePublicClient({ chainId })
  const [feed, setFeed] = useState({ marketId: null, bets: [] })

  useEffect(() => {
    if (!client || !address || !marketId) return undefined
    let stopped = false
    let fromBlock = null
    let bets = []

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
        if (!logs.length && bets.length) return
        const fresh = logs.map((log) => ({
          key: `${log.transactionHash}-${log.logIndex}`,
          marketId: Number(log.args.marketId),
          epoch: Number(log.args.epoch),
          account: log.args.account,
          up: log.args.up,
          amount: log.args.amount,
          block: log.blockNumber,
          txHash: log.transactionHash,
          // Close enough for "2m ago" without fetching every block: LUKSO slots are 12 seconds
          at: Number(headBlock.timestamp - (head - log.blockNumber) * BLOCK_SECONDS) * 1000,
        }))
        bets = [...fresh.reverse(), ...bets]
        setFeed({ marketId, bets })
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
