'use client'

/**
 * @file hooks/useEthLyxSwap.js
 * @description Everything a swap between ETH on Ethereum and LYX on LUKSO reads and sends. The trade
 * happens on Ethereum (KyberSwap) and LYX moves between the networks over Hyperlane, so:
 *
 *   ETH to LYX: trade, then move the LYX that came out to LUKSO.
 *   LYX to ETH: move the LYX to Ethereum, wait a few minutes, then trade it.
 *
 * Between the two parts the member holds LYX on Ethereum in their own wallet. Whatever stops them
 * there, components/swap/LyxOnEthereum.jsx finds that balance and offers to finish.
 */

import { useState } from 'react'
import useSWR from 'swr'
import { useBalance, useConfig, useReadContract } from 'wagmi'
import { getGasPrice, getPublicClient, readContract } from 'wagmi/actions'
import { ETHEREUM_CHAIN_ID, KYBER_ROUTER, LUKSO_CHAIN_ID, LYX_ROUTE } from '@/config/swap'
import { useSendTx } from '@/hooks/launchpad/useSendTx'
import useSwapFee from '@/hooks/useSwapFee'
import { buildExchange, quoteExchange } from '@/lib/ethereumExchange'
import { isContractCode, lyxAbi, lyxReceived, messageIdOf, moveFeeCall, moveRequest, otherChain } from '@/lib/hyperlane'
import { addMove } from '@/lib/swapMoves'

const REFRESH_MS = 20_000
// Gas for the parts done on Ethereum, with room to spare: on a copy of it, 2026-12-25, buying LYX and
// moving it used 460,000, and approving and selling it 311,000
const GAS = { ETH: 750_000n, LYX: 550_000n }

export class SwapError extends Error {}

/** Whether an address is run by a contract, on each network: `{1: boolean, 42: boolean}`, or null until known. */
export function useContractOn(address) {
  const config = useConfig()
  const { data, error } = useSWR(
    address ? ['swap-address-kind', address.toLowerCase()] : null,
    async () => {
      const chains = [ETHEREUM_CHAIN_ID, LUKSO_CHAIN_ID]
      const codes = await Promise.all(chains.map((chainId) => getPublicClient(config, { chainId }).getCode({ address })))
      return Object.fromEntries(chains.map((chainId, index) => [chainId, isContractCode(codes[index])]))
    },
    { revalidateOnFocus: false, errorRetryInterval: 5000 },
  )
  return { contractOn: data ?? null, error: error ?? null }
}

/** ETH and LYX the wallet can pay with, each on its own network. */
export const useCoinBalance = (chainId, account) => useBalance({ address: account ?? undefined, chainId, query: { enabled: Boolean(account), refetchInterval: 30_000 } })

/** LYX the wallet holds on Ethereum, halfway through a swap or left there on purpose. */
export function useLyxOnEthereum(account) {
  const { data, refetch } = useReadContract({
    address: LYX_ROUTE,
    abi: lyxAbi,
    functionName: 'balanceOf',
    args: [account],
    chainId: ETHEREUM_CHAIN_ID,
    query: { enabled: Boolean(account), refetchInterval: 30_000 },
  })
  return { balance: account ? data : undefined, refetch }
}

/**
 * The live price of a whole swap, with what the networks charge.
 * @param {{selling: 'ETH'|'LYX', amountIn: bigint, account: string|null, moves?: boolean, paused?: boolean}} options
 *   `moves` is false when the LYX is on Ethereum already and only has to be traded.
 */
export function useSwapQuote({ selling, amountIn, account, moves = true, paused = false }) {
  const config = useConfig()
  const wanted = amountIn > 0n
  const { fee: hup, error: feeError } = useSwapFee(wanted)
  const moveFrom = selling === 'ETH' ? ETHEREUM_CHAIN_ID : LUKSO_CHAIN_ID

  const read = async () => {
    const [exchange, moveFee, gasPrice] = await Promise.all([
      quoteExchange({ selling, amountIn, hup, trader: account }),
      moves ? readContract(config, moveFeeCall(moveFrom)) : 0n,
      getGasPrice(config, { chainId: ETHEREUM_CHAIN_ID }),
    ])
    return exchange && { ...exchange, moveFee, gasCost: gasPrice * GAS[selling] }
  }

  const { data, error, isLoading } = useSWR(
    wanted && hup ? ['eth-lyx-quote', selling, String(amountIn), account, moves, hup.bps, hup.recipient] : null,
    read,
    { refreshInterval: paused ? 0 : REFRESH_MS, revalidateOnFocus: false, errorRetryInterval: 5000 },
  )

  return {
    quote: data ?? null,
    hup: hup ?? null,
    error: data ? null : (error ?? (hup ? null : feeError)),
    isLoading: wanted && (hup ? isLoading : !feeError),
    noRoute: wanted && data === null,
  }
}

/**
 * The two parts a swap is made of, as actions the member's wallet confirms.
 * `step` is what is happening right now: checking, approving, exchanging, moving, or null.
 */
export function useSwapActions(account) {
  const config = useConfig()
  const { send } = useSendTx()
  const [step, setStep] = useState(null)

  const run = async (action) => {
    if (step || !account) return null
    setStep('checking')
    try {
      return await action()
    } finally {
      setStep(null)
    }
  }

  // A transaction that would fail is caught here, before the wallet opens and before it costs gas
  const rehearse = async (chainId, call, reason) => {
    try {
      await call(getPublicClient(config, { chainId }))
    } catch (cause) {
      throw new SwapError(reason, { cause })
    }
  }

  /** Trade on Ethereum. Resolves to the LYX that came out, or 0n for a sale of LYX. */
  const exchange = async ({ quote, hup }) => {
    const { selling, amountIn } = quote
    setStep('checking')
    // The price on screen can be seconds old. A small change is what slippage is for; a bigger one
    // goes back to the member instead of to the wallet
    const fresh = await quoteExchange({ selling, amountIn, hup, trader: account })
    const moved = 'The price just moved. Check the new amount and try again.'
    if (!fresh || fresh.amountOut < quote.minOut) throw new SwapError(moved)

    if (selling === 'LYX') {
      const allowance = await readContract(config, { address: LYX_ROUTE, abi: lyxAbi, functionName: 'allowance', args: [account, KYBER_ROUTER], chainId: ETHEREUM_CHAIN_ID })
      if (allowance < amountIn) {
        setStep('approving')
        await send({ account, chainId: ETHEREUM_CHAIN_ID, label: 'Allow the swap', address: LYX_ROUTE, abi: lyxAbi, functionName: 'approve', args: [KYBER_ROUTER, amountIn] })
        setStep('checking')
      }
    }

    const trade = await buildExchange(fresh, account)
    if (trade.minOut < (quote.minOut * 99n) / 100n) throw new SwapError(moved)
    const { to, data, value } = trade
    await rehearse(ETHEREUM_CHAIN_ID, (client) => client.call({ account, to, data, value }), 'The swap would fail right now, most often because the price moved or there is too little ETH for gas. Try again, or try a smaller amount.')
    setStep('exchanging')
    const receipt = await send({ account, chainId: ETHEREUM_CHAIN_ID, label: selling === 'ETH' ? 'Swap ETH to LYX' : 'Swap LYX to ETH', to, data, value })
    return selling === 'ETH' ? lyxReceived(receipt, account) : 0n
  }

  /** Send LYX to the other network, and keep track of it until it arrives. */
  const move = async ({ fromChainId, amount, recipient }) => {
    setStep('checking')
    const fee = await readContract(config, moveFeeCall(fromChainId))
    const request = moveRequest({ fromChainId, recipient, amount, fee })
    await rehearse(fromChainId, (client) => client.simulateContract({ ...request, account }), 'The move would fail right now. Check that your balance covers the amount and the network fee, then try again.')
    setStep('moving')
    const receipt = await send({ account, label: fromChainId === LUKSO_CHAIN_ID ? 'Move LYX to Ethereum' : 'Move LYX to LUKSO', ...request })
    const messageId = messageIdOf(receipt, fromChainId)
    if (messageId) addMove({ messageId, toChainId: otherChain(fromChainId), amount: String(amount), recipient })
    return receipt
  }

  return { step, isBusy: step !== null, run, exchange, move }
}
