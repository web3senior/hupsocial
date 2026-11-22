'use client'

import { useMemo, useState } from 'react'
import { useConnection, useReadContracts, useSwitchChain, useWriteContract } from 'wagmi'
import { waitForTransactionReceipt } from 'wagmi/actions'
import { hexToString } from 'viem'
import { CONTRACTS, config } from '@/config/wagmi'
import updownAbi from '@/abis/HupUpDown.json'
import { toast } from '@/components/NextToast'
import { shortTxError } from '@/lib/utils'

const CHAIN_ID = 42
// The live contract first, then the retired one that may still owe wallets money
const SOURCES = [
  { address: CONTRACTS[`chain${CHAIN_ID}`]?.updown, legacy: false },
  { address: CONTRACTS[`chain${CHAIN_ID}`]?.updownV1, legacy: true },
].filter((source) => source.address)
// Each market's most recent rounds per wallet that are checked; older unclaimed ones still claim
// from the market's own page, which reads the same way
const RECENT_ROUNDS = 100

/**
 * Everything the connected wallet can claim across Up or Down, on the live contract and the
 * retired 1.0.0 one: per market, the rounds that pay (winnings or refunds) and how much. Reads go
 * market count → markets → each wallet's round list → claimable per round, so a claim sends only
 * rounds that pay.
 * @returns {{ rows: Array<{ key: string, contract: string, legacy: boolean, marketId: bigint, symbol: string, duration: number, epochs: bigint[], amount: bigint }>, total: bigint, busy: string|null, claim: (rows: Array) => Promise<void> }}
 */
export default function useClaims() {
  const { address, chain: walletChain } = useConnection()
  const switchChain = useSwitchChain({ config })
  const { writeContractAsync } = useWriteContract()
  const [busy, setBusy] = useState(null)
  const enabled = Boolean(address && SOURCES.length)

  const { data: countReads } = useReadContracts({
    contracts: SOURCES.map((source) => ({ address: source.address, abi: updownAbi, functionName: 'marketCount', chainId: CHAIN_ID })),
    query: { enabled, staleTime: 60_000 },
  })
  const markets = useMemo(
    () =>
      SOURCES.flatMap((source, s) =>
        Array.from({ length: Number(countReads?.[s]?.result ?? 0n) }, (_, i) => ({ ...source, marketId: BigInt(i + 1) }))
      ),
    [countReads]
  )

  const { data: marketReads } = useReadContracts({
    contracts: markets.flatMap((market) => [
      { address: market.address, abi: updownAbi, functionName: 'getMarket', args: [market.marketId], chainId: CHAIN_ID },
      { address: market.address, abi: updownAbi, functionName: 'userEpochCount', args: [market.marketId, address], chainId: CHAIN_ID },
    ]),
    query: { enabled: enabled && markets.length > 0, staleTime: 30_000 },
  })
  const played = useMemo(
    () =>
      markets
        .map((market, i) => {
          const info = marketReads?.[i * 2]?.result
          const count = marketReads?.[i * 2 + 1]?.result ?? 0n
          return info ? { ...market, symbol: hexToString(info.symbol, { size: 32 }), duration: Number(info.duration), count } : null
        })
        .filter((market) => market && market.count > 0n),
    [markets, marketReads]
  )

  const { data: epochReads } = useReadContracts({
    contracts: played.map((market) => {
      const from = market.count > BigInt(RECENT_ROUNDS) ? market.count - BigInt(RECENT_ROUNDS) : 0n
      return { address: market.address, abi: updownAbi, functionName: 'getUserEpochs', args: [market.marketId, address, from, BigInt(RECENT_ROUNDS)], chainId: CHAIN_ID }
    }),
    query: { enabled: enabled && played.length > 0, staleTime: 30_000 },
  })
  const checks = useMemo(
    () => played.flatMap((market, i) => (epochReads?.[i]?.result ?? []).map((epoch) => ({ market, epoch }))),
    [played, epochReads]
  )

  const { data: owedReads, refetch } = useReadContracts({
    contracts: checks.map(({ market, epoch }) => ({
      address: market.address,
      abi: updownAbi,
      functionName: 'claimable',
      args: [market.marketId, address, [epoch]],
      chainId: CHAIN_ID,
    })),
    query: { enabled: enabled && checks.length > 0, refetchInterval: 30_000 },
  })

  const rows = useMemo(() => {
    if (!enabled) return []
    const byMarket = new Map()
    checks.forEach(({ market, epoch }, i) => {
      const amount = owedReads?.[i]?.result ?? 0n
      if (amount === 0n) return
      const key = `${market.address}-${market.marketId}`
      const row = byMarket.get(key) || { key, contract: market.address, legacy: market.legacy, marketId: market.marketId, symbol: market.symbol, duration: market.duration, epochs: [], amount: 0n }
      row.epochs.push(epoch)
      row.amount += amount
      byMarket.set(key, row)
    })
    return [...byMarket.values()].sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0))
  }, [enabled, checks, owedReads])
  const total = rows.reduce((sum, row) => sum + row.amount, 0n)

  /** Claims the given rows, one transaction each, stopping at the first that fails. */
  const claim = async (list, successText) => {
    if (!list.length) return
    setBusy(list.length === 1 ? list[0].key : 'all')
    try {
      if (walletChain?.id !== CHAIN_ID) await switchChain.mutateAsync({ chainId: CHAIN_ID })
      for (const row of list) {
        const hash = await writeContractAsync({ address: row.contract, abi: updownAbi, chainId: CHAIN_ID, functionName: 'claim', args: [address, row.marketId, row.epochs] })
        const receipt = await waitForTransactionReceipt(config, { hash, chainId: CHAIN_ID })
        if (receipt.status !== 'success') throw new Error('Transaction reverted')
      }
      toast(successText, 'success')
    } catch (error) {
      toast(shortTxError(error, 'Claim failed'), 'error')
    } finally {
      setBusy(null)
      refetch()
    }
  }

  return { rows, total, busy, claim }
}
