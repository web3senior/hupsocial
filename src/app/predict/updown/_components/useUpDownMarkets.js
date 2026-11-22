'use client'

import { useEffect, useMemo, useState } from 'react'
import { useReadContracts } from 'wagmi'
import { hexToString } from 'viem'
import { CONTRACTS } from '@/config/wagmi'
import updownAbi from '@/abis/HupUpDown.json'

export const CHAIN_ID = 42
export const ADDRESS = CONTRACTS[`chain${CHAIN_ID}`]?.updown || null
// Four hours of 5 minute rounds; getRounds serves up to 100 in one call
const VOLUME_ROUNDS = 48

/** Unix seconds, ticking every few seconds: enough to roll each market onto its next round. */
function useNowSeconds(stepMs = 5_000) {
  const [now, setNow] = useState(null)
  useEffect(() => {
    const tick = () => setNow(Math.floor(Date.now() / 1000))
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, stepMs)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [stepMs])
  return now
}

/**
 * Every open Up or Down market, straight from HupUpDown: its coin and round length, how its next
 * round leans (the pots on each side), and the LYX staked in its open round and its last 48 rounds.
 * Markets with betting turned off are left out.
 * @returns {{ markets: Array<{ id: number, symbol: string, duration: number, minBet: bigint, next: Object|null, volume: bigint }>, loading: boolean, deployed: boolean }}
 */
export default function useUpDownMarkets() {
  const now = useNowSeconds()

  const { data: countRead, isLoading: countLoading } = useReadContracts({
    contracts: [{ address: ADDRESS, abi: updownAbi, functionName: 'marketCount', chainId: CHAIN_ID }],
    query: { enabled: Boolean(ADDRESS), staleTime: 60_000 },
  })
  const count = Number(countRead?.[0]?.result ?? 0n)

  const { data: marketReads, isLoading: marketsLoading } = useReadContracts({
    contracts: Array.from({ length: count }, (_, i) => ({
      address: ADDRESS,
      abi: updownAbi,
      functionName: 'getMarket',
      args: [BigInt(i + 1)],
      chainId: CHAIN_ID,
    })),
    query: { enabled: count > 0, staleTime: 60_000 },
  })

  const open = useMemo(
    () =>
      (marketReads || [])
        .map((read, i) =>
          read.status === 'success'
            ? { id: i + 1, symbol: hexToString(read.result.symbol, { size: 32 }), duration: Number(read.result.duration), minBet: read.result.minBet, active: read.result.active }
            : null
        )
        .filter((market) => market?.active),
    [marketReads]
  )

  // Each market keeps its own clock: its next round, and the stretch of rounds behind it
  const { data: roundReads } = useReadContracts({
    contracts: now
      ? open.flatMap((market) => {
          const current = Math.floor(now / market.duration)
          return [
            { address: ADDRESS, abi: updownAbi, functionName: 'getRound', args: [BigInt(market.id), BigInt(current + 1)], chainId: CHAIN_ID },
            { address: ADDRESS, abi: updownAbi, functionName: 'getRounds', args: [BigInt(market.id), BigInt(current - VOLUME_ROUNDS + 1), BigInt(VOLUME_ROUNDS)], chainId: CHAIN_ID },
          ]
        })
      : [],
    query: { enabled: Boolean(now && open.length), refetchInterval: 15_000 },
  })

  const markets = useMemo(
    () =>
      open.map((market, i) => {
        const next = roundReads?.[i * 2]?.result ?? null
        const rounds = roundReads?.[i * 2 + 1]?.result ?? []
        // The open round counts too: on a weekly or monthly market it holds nearly all the money
        const staked = rounds.reduce((sum, round) => sum + round.upPool + round.downPool, 0n)
        const volume = staked + (next ? next.upPool + next.downPool : 0n)
        return { ...market, next, volume }
      }),
    [open, roundReads]
  )

  return { markets, loading: Boolean(ADDRESS) && (countLoading || (count > 0 && marketsLoading)), deployed: Boolean(ADDRESS) }
}
