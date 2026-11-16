'use client'

/**
 * @file hooks/stocks/useBasketExecution.js
 * @description Carries out a basket's trade plan in the owner's wallet.
 *
 * Batched where the wallet can (EIP-5792 atomic calls: smart wallets, and EOAs upgraded by
 * EIP-7702): every leg is quoted, and the approvals and swaps go out as atomic bundles, each landing
 * whole or not at all. Wallets cap a bundle (MetaMask: ten calls), so approvals are shared per token
 * and spender, and a plan past the cap goes out as a few bundles, sells first. Sells are quoted first; the buys are
 * sized from the least the sells can return (the quote's toAmountMin), so a sell filling at its
 * slippage limit can't leave a buy short and revert the bundle.
 *
 * Anywhere else, one leg at a time: a fresh quote (lib/stocks/swap.js: the direct pool or KyberSwap) (prices move between legs, so nothing is
 * quoted ahead), an exact-amount approval when the router's allowance is short, the swap itself.
 * A leg that fails stops the run: the rest would be planned from holdings that are no longer
 * true, so the page re-plans instead.
 *
 * Either way the receipt is handed to the server, which reads it from the chain before booking.
 */

import { useCallback, useRef, useState } from 'react'
import { useConfig } from 'wagmi'
import {
  getCapabilities,
  getConnection,
  readContract,
  sendCalls,
  sendTransaction,
  switchChain,
  waitForCallsStatus,
  waitForTransactionReceipt,
  writeContract,
} from 'wagmi/actions'
import { encodeFunctionData, erc20Abi, parseUnits } from 'viem'
import { describeWalletError, isUserRejection } from '@/lib/walletErrors'
import { quoteSwap } from '@/lib/stocks/swap'

export const LEG_STATES = {
  waiting: 'Waiting',
  quoting: 'Getting a price',
  approving: 'Approve in your wallet',
  swapping: 'Confirm the trade',
  signing: 'Approve all in your wallet',
  confirming: 'Confirming onchain',
  recording: 'Saving',
  done: 'Done',
  failed: 'Failed',
}

// A wallet can cancel a transaction after handing back its hash (MetaMask smart transactions do),
// so no receipt is awaited forever
const RECEIPT_TIMEOUT_MS = 180_000
// A bundle of a dozen swaps can sit in a bundler's queue a while before it lands
const BATCH_TIMEOUT_MS = 180_000

// The most calls a wallet takes in one batch: MetaMask refuses past ten ("Batch size cannot exceed
// 10"). A plan larger than that goes out as several batches, sells first.
const MAX_BATCH_CALLS = 10

/**
 * Legs grouped so each group's calls (its swaps plus one approval per distinct token and spender)
 * stay within MAX_BATCH_CALLS. Order is kept, so sells, which come first, land before the buys they
 * fund. Counted at the worst case, an approval for every pair, since allowances are read later.
 */
const batchGroups = (entries) => {
  const groups = []
  let current = []
  let pairs = new Set()
  for (const entry of entries) {
    const pair = entry.quote.approvalAddress ? `${entry.leg.fromToken}:${entry.quote.approvalAddress}`.toLowerCase() : null
    const cost = 1 + (pair && !pairs.has(pair) ? 1 : 0)
    if (current.length && current.length + pairs.size + cost > MAX_BATCH_CALLS) {
      groups.push(current)
      current = []
      pairs = new Set()
    }
    current.push(entry)
    if (pair) pairs.add(pair)
  }
  if (current.length) groups.push(current)
  return groups
}

const failureMessage = (caught, fallback) =>
  isUserRejection(caught) ? 'You declined in your wallet.' : describeWalletError(caught, { fallback: caught?.message || fallback })

/** Whether the wallet can sign a whole plan at once: EIP-5792 atomic batching on this chain. */
export const walletCanBatch = async (config, { account, chainId }) => {
  if (!account) return false
  try {
    const capabilities = await getCapabilities(config, { account, chainId })
    return ['supported', 'ready'].includes(capabilities?.atomic?.status)
  } catch {
    return false
  }
}

export function useBasketExecution({ basketId, chainId, account, request }) {
  const config = useConfig()
  const [legs, setLegs] = useState([])
  const [running, setRunning] = useState(false)
  const [error, setError] = useState(null)
  const stopRef = useRef(false)

  const patch = (index, change) => setLegs((current) => current.map((leg, at) => (at === index ? { ...leg, ...change } : leg)))
  const patchAll = (change) => setLegs((current) => current.map((leg) => ({ ...leg, ...change })))

  const ensureChain = useCallback(async () => {
    if (getConnection(config).chainId !== chainId) await switchChain(config, { chainId })
  }, [config, chainId])

  const runLeg = useCallback(
    async (leg, index) => {
      patch(index, { state: 'quoting', error: null })
      const quote = await quoteSwap({
        chainId,
        fromToken: leg.fromToken,
        toToken: leg.toToken,
        fromAmount: leg.fromAmount,
        fromAddress: account,
      })
      patch(index, { quote })

      await ensureChain()
      const amount = BigInt(leg.fromAmount)
      if (quote.approvalAddress) {
        const allowance = await readContract(config, {
          address: leg.fromToken,
          abi: erc20Abi,
          functionName: 'allowance',
          args: [account, quote.approvalAddress],
          chainId,
        })
        if (allowance < amount) {
          patch(index, { state: 'approving' })
          const approveHash = await writeContract(config, {
            account,
            address: leg.fromToken,
            abi: erc20Abi,
            functionName: 'approve',
            args: [quote.approvalAddress, amount],
            chainId,
          })
          await waitForTransactionReceipt(config, { hash: approveHash, chainId, timeout: RECEIPT_TIMEOUT_MS })
        }
      }

      patch(index, { state: 'swapping' })
      const hash = await sendTransaction(config, {
        account,
        chainId,
        to: quote.transaction.to,
        data: quote.transaction.data,
        value: BigInt(quote.transaction.value || 0),
        ...(quote.transaction.gasLimit ? { gas: BigInt(quote.transaction.gasLimit) } : {}),
      })
      patch(index, { state: 'confirming', hash })
      const receipt = await waitForTransactionReceipt(config, { hash, chainId, timeout: RECEIPT_TIMEOUT_MS })
      if (receipt.status !== 'success') throw new Error('The trade reverted onchain. Nothing was spent beyond gas.')

      patch(index, { state: 'recording' })
      const { trade } = await request(`/api/v1/stocks/baskets/${basketId}/trades`, {
        method: 'POST',
        body: JSON.stringify({ txHash: hash, token: leg.address }),
      })
      patch(index, { state: 'done', trade })
    },
    [basketId, chainId, account, config, request, ensureChain]
  )

  const runSequential = useCallback(
    async (plan) => {
      for (let index = 0; index < plan.length; index += 1) {
        if (stopRef.current) return false
        try {
          await runLeg(plan[index], index)
        } catch (caught) {
          const message = failureMessage(caught, 'The trade failed.')
          patch(index, { state: 'failed', error: message })
          setError(message)
          return false
        }
      }
      return true
    },
    [runLeg]
  )

  /**
   * The calls for one group: one approval per token and spender, for the group's total and only
   * where the allowance falls short (six buys from one stablecoin through two routers is two
   * approvals, not six), then each swap in order.
   */
  const groupCalls = useCallback(
    async (group) => {
      const needs = new Map()
      for (const { leg, quote } of group) {
        if (!quote.approvalAddress) continue
        const key = `${leg.fromToken}:${quote.approvalAddress}`.toLowerCase()
        const current = needs.get(key) ?? { token: leg.fromToken, spender: quote.approvalAddress, amount: 0n }
        current.amount += BigInt(leg.fromAmount)
        needs.set(key, current)
      }
      const approvals = []
      for (const { token, spender, amount } of needs.values()) {
        const allowance = await readContract(config, {
          address: token,
          abi: erc20Abi,
          functionName: 'allowance',
          args: [account, spender],
          chainId,
        })
        if (allowance < amount)
          approvals.push({ to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [spender, amount] }) })
      }
      const swaps = group.map(({ quote }) => ({
        to: quote.transaction.to,
        data: quote.transaction.data,
        value: BigInt(quote.transaction.value || 0),
      }))
      return [...approvals, ...swaps]
    },
    [account, chainId, config]
  )

  /** The whole plan as one atomic bundle. Resolves to true when it landed and was booked. */
  const runBatch = useCallback(
    async (plan, cash) => {
      try {
        patchAll({ state: 'quoting', error: null })
        const sells = plan.filter((leg) => leg.side === 'sell')
        const buys = plan.filter((leg) => leg.side === 'buy')

        // Sequential on purpose: the quote sources rate-limit bursts from one browser
        const sellQuotes = []
        for (const leg of sells) {
          sellQuotes.push(
            await quoteSwap({ chainId, fromToken: leg.fromToken, toToken: leg.toToken, fromAmount: leg.fromAmount, fromAddress: account })
          )
        }

        // The buys were planned on the sells returning their planned dollars. What the wallet
        // already holds covers the rest; the sells are counted at their guaranteed minimum.
        const buyTotal = buys.reduce((sum, leg) => sum + BigInt(leg.fromAmount), 0n)
        const sellPlanned = sells.reduce((sum, leg) => sum + parseUnits(leg.usd.toFixed(Math.min(cash.decimals, 6)), cash.decimals), 0n)
        const sellMin = sellQuotes.reduce((sum, quote) => sum + BigInt(quote.toAmountMin || 0), 0n)
        const fromWallet = buyTotal > sellPlanned ? buyTotal - sellPlanned : 0n
        const available = fromWallet + sellMin
        const sized = buys.map((leg) => ({
          ...leg,
          fromAmount: (available < buyTotal && buyTotal > 0n
            ? (BigInt(leg.fromAmount) * available) / buyTotal
            : BigInt(leg.fromAmount)
          ).toString(),
        }))

        const buyQuotes = []
        for (const leg of sized) {
          if (BigInt(leg.fromAmount) <= 0n) throw new Error('The sells would not cover the buys at today’s prices. Try again in a minute.')
          buyQuotes.push(
            await quoteSwap({ chainId, fromToken: leg.fromToken, toToken: leg.toToken, fromAmount: leg.fromAmount, fromAddress: account })
          )
        }

        const ordered = [...sells, ...sized]
        const quotes = [...sellQuotes, ...buyQuotes]
        setLegs(ordered.map((leg, index) => ({ ...leg, quote: quotes[index], state: 'waiting', error: null, hash: null })))

        const groups = batchGroups(ordered.map((leg, index) => ({ leg, quote: quotes[index], index })))
        await ensureChain()
        let lastHash = null
        for (let g = 0; g < groups.length; g++) {
          let group = groups[g]
          // A later group is priced again right before it is signed: by then the earlier ones have
          // landed, and a quote from before them could have gone stale
          if (g > 0) {
            group = []
            for (const entry of groups[g]) {
              const quote = await quoteSwap({
                chainId,
                fromToken: entry.leg.fromToken,
                toToken: entry.leg.toToken,
                fromAmount: entry.leg.fromAmount,
                fromAddress: account,
              })
              group.push({ ...entry, quote })
            }
          }
          const indexes = new Set(group.map((entry) => entry.index))
          const mark = (change) => setLegs((current) => current.map((leg, index) => (indexes.has(index) ? { ...leg, ...change } : leg)))
          mark({ state: 'signing' })

          const calls = await groupCalls(group)
          const { id } = await sendCalls(config, { account, chainId, calls, forceAtomic: true })
          mark({ state: 'confirming' })
          const result = await waitForCallsStatus(config, { id, timeout: BATCH_TIMEOUT_MS })
          if (result.status !== 'success')
            throw new Error(
              g > 0
                ? 'These trades reverted onchain; the ones above went through. Re-plan to finish.'
                : 'The trades reverted onchain. Nothing was spent beyond gas.'
            )

          mark({ state: 'recording' })
          const hashes = [...new Set((result.receipts ?? []).map((receipt) => receipt.transactionHash).filter(Boolean))]
          if (!hashes.length) throw new Error('The wallet did not return a transaction. Refresh the page to see your holdings.')
          const booked = group.map((entry) => ({ token: entry.leg.address, usd: entry.quote.fromAmountUsd ?? entry.leg.usd }))
          for (const hash of hashes) {
            await request(`/api/v1/stocks/baskets/${basketId}/trades`, {
              method: 'POST',
              body: JSON.stringify({ txHash: hash, legs: booked }),
            })
          }
          lastHash = hashes.at(-1)
          mark({ state: 'done', hash: lastHash })
        }
        return true
      } catch (caught) {
        const message = failureMessage(caught, 'The trades failed.')
        // Trades from an earlier group that landed stay done; everything else is marked failed,
        // with the reason on the first of them
        setLegs((current) => {
          const firstOpen = current.findIndex((leg) => leg.state !== 'done')
          return current.map((leg, index) =>
            leg.state === 'done' ? leg : { ...leg, state: 'failed', error: index === firstOpen ? message : null }
          )
        })
        setError(message)
        return false
      }
    },
    [basketId, chainId, account, config, request, ensureChain, groupCalls]
  )

  /**
   * Runs a plan ({ legs, cash } from the plan route); resolves to true when every leg landed.
   * Batches when the wallet can and there is more than one leg to sign.
   */
  const run = useCallback(
    async ({ legs: plan, cash }, { batch = false } = {}) => {
      stopRef.current = false
      setError(null)
      setLegs(plan.map((leg) => ({ ...leg, state: 'waiting', error: null, hash: null })))
      setRunning(true)
      try {
        return batch && plan.length > 1 && cash ? await runBatch(plan, cash) : await runSequential(plan)
      } finally {
        setRunning(false)
      }
    },
    [runBatch, runSequential]
  )

  const stop = useCallback(() => {
    stopRef.current = true
  }, [])

  return { legs, running, error, run, stop }
}
