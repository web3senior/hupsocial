'use client'

/**
 * @file hooks/stocks/useStockTrade.js
 * @description One buy or sell of a tokenized stock from a stock page, outside any basket.
 *
 * Steps: a quote (lib/stocks/swap.js: the direct pool or KyberSwap), an exact-amount approval when
 * the spender's allowance is short, a dry run of the swap, the swap, and its receipt. Nothing is
 * booked on Hup's side, because there is no basket to book it against: the wallet is the record.
 *
 * What keeps a trade from failing in the wallet:
 *   - the quote the trader reviewed is sent only while fresh (QUOTE_MAX_AGE_MS); an older one is
 *     re-quoted, and if the new price would pay less than the reviewed minimum, the trade stops
 *     and asks for a fresh review rather than quietly accepting a worse price;
 *   - the swap is simulated from the trader's address (after the approval) before the wallet is
 *     asked; a simulated revert gets one re-quote, then the reason in plain words;
 *   - no wait is open-ended: a wallet can cancel a transaction after handing back its hash
 *     (MetaMask smart transactions do), so receipts are awaited with a timeout.
 */

import { useCallback, useState } from 'react'
import { useConfig } from 'wagmi'
import {
  getConnection,
  getPublicClient,
  readContract,
  sendTransaction,
  switchChain,
  waitForTransactionReceipt,
  writeContract,
} from 'wagmi/actions'
import { decodeErrorResult, erc20Abi } from 'viem'
import { quoteSwap } from '@/lib/stocks/swap'
import routerAbi from '@/abis/HupStockRouter.json'
import { describeWalletError, isUserRejection } from '@/lib/walletErrors'

export const TRADE_STEPS = {
  quoting: 'Getting a fresh price',
  approving: 'Approve in your wallet',
  checking: 'Checking the trade',
  swapping: 'Confirm the trade',
  confirming: 'Confirming onchain',
}

// A reviewed quote older than this is priced again before it is sent
const QUOTE_MAX_AGE_MS = 25_000
const APPROVAL_TIMEOUT_MS = 120_000
const SWAP_TIMEOUT_MS = 180_000

class TradeError extends Error {}

/** A simulated revert in words: the router's own errors by name, anything else generically. */
const revertReason = (error) => {
  const data = error?.data ?? error?.cause?.data ?? error?.walk?.((cause) => cause?.data)?.data
  if (typeof data === 'string' && data.startsWith('0x') && data.length >= 10) {
    try {
      const { errorName } = decodeErrorResult({ abi: routerAbi, data })
      const reasons = {
        InsufficientOutput: 'The price moved past your slippage limit since the quote.',
        Expired: 'The quote expired before it was sent.',
        PartialFill: 'The pool can’t fill a trade this size. Try a smaller amount.',
        PoolNotFound: 'That pool is no longer available.',
      }
      if (reasons[errorName]) return reasons[errorName]
    } catch {
      // Not one of the router's errors: a KyberSwap route or a token's own check
    }
  }
  return 'The trade would fail onchain right now, most often because the price moved. Try again, or try a smaller amount.'
}

const waitFor = async (config, { hash, chainId, timeout, what }) => {
  try {
    return await waitForTransactionReceipt(config, { hash, chainId, timeout })
  } catch (error) {
    if (/timed? ?out|WaitForTransactionReceiptTimeoutError/i.test(`${error?.name} ${error?.message}`)) {
      throw new TradeError(
        `The ${what} wasn’t confirmed after ${Math.round(timeout / 60_000)} minutes. If your wallet shows it as cancelled or failed, nothing was spent; check its activity before trying again.`
      )
    }
    throw error
  }
}

export function useStockTrade({ chainId, account }) {
  const config = useConfig()
  const [step, setStep] = useState(null)
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)

  /**
   * @param {{fromToken: string, toToken: string, fromAmount: bigint, quote?: object, slippage?: number}} trade
   *   `quote`, when given, is the one the trader reviewed: sent as is while fresh and built for this
   *   wallet and amount; otherwise priced again, and never below its reviewed minimum.
   * @returns {Promise<string|false>} the transaction hash once the swap is confirmed, else false
   */
  const trade = useCallback(
    async ({ fromToken, toToken, fromAmount, quote: reviewed = null, slippage }) => {
      setError(null)
      setResult(null)
      const fresh = async () => {
        setStep('quoting')
        const next = await quoteSwap({ chainId, fromToken, toToken, fromAmount: fromAmount.toString(), fromAddress: account, slippage })
        // The reviewed minimum is the trader's floor: a new price under it needs their say-so
        if (reviewed && BigInt(next.toAmount) < BigInt(reviewed.toAmountMin)) {
          throw new TradeError(
            'The price moved since you reviewed it and you’d now get less than your minimum. Review the new price and confirm again.'
          )
        }
        return next
      }

      try {
        const usable =
          reviewed &&
          reviewed.forAccount?.toLowerCase() === String(account).toLowerCase() &&
          reviewed.fromAmount === fromAmount.toString() &&
          Date.now() - (reviewed.quotedAt ?? 0) < QUOTE_MAX_AGE_MS
        let quote = usable ? reviewed : await fresh()

        if (getConnection(config).chainId !== chainId) await switchChain(config, { chainId })

        const approveFor = async (spender) => {
          if (!spender) return
          const allowance = await readContract(config, {
            address: fromToken,
            abi: erc20Abi,
            functionName: 'allowance',
            args: [account, spender],
            chainId,
          })
          if (allowance >= fromAmount) return
          setStep('approving')
          const approveHash = await writeContract(config, {
            account,
            address: fromToken,
            abi: erc20Abi,
            functionName: 'approve',
            args: [spender, fromAmount],
            chainId,
          })
          await waitFor(config, { hash: approveHash, chainId, timeout: APPROVAL_TIMEOUT_MS, what: 'approval' })
        }
        await approveFor(quote.approvalAddress)

        // A dry run from the trader's own address, with the approval in place: a revert here costs
        // nothing, where the same revert in the wallet would cancel or cost gas
        const client = getPublicClient(config, { chainId })
        const simulate = (q) =>
          client.call({ account, to: q.transaction.to, data: q.transaction.data, value: BigInt(q.transaction.value || 0) })
        setStep('checking')
        try {
          await simulate(quote)
        } catch (firstError) {
          quote = await fresh()
          await approveFor(quote.approvalAddress)
          setStep('checking')
          try {
            await simulate(quote)
          } catch (secondError) {
            throw new TradeError(revertReason(secondError) || revertReason(firstError))
          }
        }

        setStep('swapping')
        const hash = await sendTransaction(config, {
          account,
          chainId,
          to: quote.transaction.to,
          data: quote.transaction.data,
          value: BigInt(quote.transaction.value || 0),
          ...(quote.transaction.gasLimit ? { gas: BigInt(quote.transaction.gasLimit) } : {}),
        })
        setStep('confirming')
        const receipt = await waitFor(config, { hash, chainId, timeout: SWAP_TIMEOUT_MS, what: 'trade' })
        if (receipt.status !== 'success') throw new TradeError('The trade reverted onchain. Nothing was spent beyond gas.')
        setResult({ hash, quote })
        return hash
      } catch (caught) {
        setError(
          caught instanceof TradeError
            ? caught.message
            : isUserRejection(caught)
              ? 'You declined in your wallet.'
              : describeWalletError(caught, { fallback: caught?.message || 'The trade failed.' })
        )
        return false
      } finally {
        setStep(null)
      }
    },
    [chainId, account, config]
  )

  return { trade, step, error, result, busy: step !== null, clearError: () => setError(null) }
}
