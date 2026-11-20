/**
 * @file lib/stocks/swap.js
 * @description Quotes for stock trades, called from the browser, all through KyberSwap.
 *
 * KyberSwap is called directly, with no aggregator-of-aggregators in between, so no third party
 * fee on top. It reaches every pool a stock trades in: Aerodrome CL pools, and the special pools
 * some stocks trade best in (NVDAc and AAPLc on Base, for instance). The trader signs Kyber's own
 * well-known router, never a Hup contract.
 *
 * Hup's fee (config/stocks.js STOCK_TRADE_FEE) rides on Kyber's integrator fee: taken inside the
 * swap and paid to Hup's fee wallet from the input on a buy and from the output on a sell. That is
 * the stablecoin, or the native coin (config/stocks.js NATIVE_TOKEN) when the trader pays with it
 * or sells into it; either way the quote prices it in dollars.
 *
 * Browser-side, quoting from where the trader is, with no server keys or funds involved.
 */

import { getAddress, isAddress, isAddressEqual } from 'viem'
import { STOCK_TRADE_FEE, isNativeToken, issuerByChain } from '@/config/stocks'

export const DEFAULT_SLIPPAGE = 0.01
export const MAX_SLIPPAGE = 0.05
const FETCH_TIMEOUT_MS = 15_000
// A quote is acted on within seconds; the deadline only stops a transaction stuck for minutes
const DEADLINE_SECONDS = 20 * 60
const KYBER = 'https://aggregator-api.kyberswap.com'

const clampSlippage = (value) => Math.min(Math.max(Number(value) || DEFAULT_SLIPPAGE, 0.001), MAX_SLIPPAGE)
const minimumOf = (amount, slippage) => (BigInt(amount) * BigInt(Math.round((1 - slippage) * 10_000))) / 10_000n

const getJson = async (url, init) => {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  const data = await response.json().catch(() => ({}))
  return { response, data }
}

/** KyberSwap: a route, then a built transaction for this trader with the slippage applied and Hup's fee on it. */
const quoteKyber = async ({ chainId, fromToken, toToken, fromAmount, fromAddress, slippage, buying }, fee) => {
  const issuer = issuerByChain(chainId)
  if (!issuer?.kyberChain) return null
  const params = new URLSearchParams({ tokenIn: getAddress(fromToken), tokenOut: getAddress(toToken), amountIn: String(fromAmount) })
  // Not when the trader is the fee wallet itself: paying yourself is pointless, and a route that
  // moves the fee from sender to recipient reverts with "sender != recipient" (checked 2026-11-16)
  const charging = fee.bps > 0 && isAddress(fee.recipient ?? '') && !isAddressEqual(fee.recipient, fromAddress)
  // Hup's fee in the trade's money side either way: the input on a buy, the output on a sell
  if (charging) {
    params.set('feeAmount', String(fee.bps))
    params.set('isInBps', 'true')
    params.set('chargeFeeBy', buying ? 'currency_in' : 'currency_out')
    params.set('feeReceiver', getAddress(fee.recipient))
  }
  const { response, data } = await getJson(`${KYBER}/${issuer.kyberChain}/api/v1/routes?${params}`)
  const summary = data?.data?.routeSummary
  if (!response.ok || !summary) return null

  const built = await getJson(`${KYBER}/${issuer.kyberChain}/api/v1/route/build`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      routeSummary: summary,
      sender: getAddress(fromAddress),
      recipient: getAddress(fromAddress),
      slippageTolerance: Math.round(slippage * 10_000),
      deadline: Math.floor(Date.now() / 1000) + DEADLINE_SECONDS,
      source: 'hup',
    }),
  })
  const tx = built.data?.data
  if (!built.response.ok || !tx?.data || !isAddress(tx.routerAddress ?? '')) return null

  // Kyber's amountOut is what reaches the trader, after a fee charged on the output (checked
  // 2026-11-16: a 0.25% currency_out fee lowered it by 0.25% plus drift), and the build applies the
  // slippage to that same figure, so the trader's minimum holds
  const amountOut = BigInt(tx.amountOut ?? summary.amountOut)
  // extraFee.feeAmount echoes the rate sent (in bps), so the fee itself is worked out here: a share
  // of the money in on a buy, or of the gross money out on a sell
  const bps = BigInt(fee.bps)
  const hupFee = !charging
    ? null
    : buying
      ? ((BigInt(fromAmount) * bps) / 10_000n).toString()
      : ((amountOut * bps) / (10_000n - bps)).toString()
  return {
    route: 'kyber',
    tool: 'KyberSwap',
    toAmount: amountOut.toString(),
    toAmountMin: minimumOf(amountOut, slippage).toString(),
    hupFee,
    // Kyber's dollar values of each side, 0 when it has no price: they price a native-coin side
    amountInUsd: Number(tx.amountInUsd ?? summary.amountInUsd) || 0,
    amountOutUsd: Number(tx.amountOutUsd ?? summary.amountOutUsd) || 0,
    // No approval when the native coin goes in: it rides as the transaction's value
    approvalAddress: isNativeToken(fromToken) ? null : getAddress(tx.routerAddress),
    transaction: {
      to: getAddress(tx.routerAddress),
      data: tx.data,
      value: BigInt(tx.transactionValue ?? 0).toString(),
      chainId,
      // Left to the wallet to estimate: Kyber's own figure runs short on some routes (a Metric
      // propAMM swap reverted "Call failed" at Kyber's 850k and succeeded with more, 2026-11-16)
      gasLimit: null,
    },
  }
}

/**
 * KyberSwap's route for one trade, as a transaction to send.
 * @param {{chainId: number, fromToken: string, toToken: string, fromAmount: string, fromAddress: string, slippage?: number}} input
 * Either side that isn't the stock may be the issuer's stablecoin or the native coin (NATIVE_TOKEN).
 * @returns {Promise<{route: 'kyber', tool: string, toAmount: string, toAmountMin: string, hupFee: string|null, amountInUsd: number, amountOutUsd: number, fees: {name: string, usd: number}[], feesUsd: number, approvalAddress: string|null, transaction: {to: string, data: string, value: string, chainId: number, gasLimit: string|null}}>}
 */
export const quoteSwap = async ({ chainId, fromToken, toToken, fromAmount, fromAddress, slippage = DEFAULT_SLIPPAGE }) => {
  if (![fromToken, toToken, fromAddress].every((value) => isAddress(value ?? ''))) throw new Error('Bad address')
  if (!/^[1-9][0-9]{0,40}$/.test(String(fromAmount))) throw new Error('Bad amount')
  const issuer = issuerByChain(chainId)
  if (!issuer) throw new Error('Unsupported chain')

  const input = {
    chainId,
    fromToken,
    toToken,
    fromAmount: String(fromAmount),
    fromAddress,
    slippage: clampSlippage(slippage),
    buying: isNativeToken(fromToken) || isAddressEqual(fromToken, issuer.cash.address),
  }
  const fee = { bps: STOCK_TRADE_FEE.active ? STOCK_TRADE_FEE.bps : 0, recipient: STOCK_TRADE_FEE.recipient }
  const best = await quoteKyber(input, fee).catch(() => null)
  if (!best) throw new Error('No route for this trade right now. Try a smaller amount, or again in a minute.')

  // Hup's fee in the stablecoin reads as dollars (USDT on BNB Chain has 18 decimals, the rest 6);
  // in the native coin it is priced by Kyber's dollar value of that side, the same share of it
  const feeUsd = (() => {
    if (!best.hupFee) return 0
    if (!(input.buying ? isNativeToken(fromToken) : isNativeToken(toToken))) return Number(best.hupFee) / 10 ** issuer.cash.decimals
    const [side, sideUsd] = input.buying ? [input.fromAmount, best.amountInUsd] : [best.toAmount, best.amountOutUsd]
    return Number(side) > 0 ? (Number(best.hupFee) / Number(side)) * sideUsd : 0
  })()
  const fees = feeUsd > 0 ? [{ name: `Hup fee (${fee.bps / 100}%)`, usd: feeUsd }] : []
  // What it was built for, so a reviewed quote is only ever sent by the wallet and amount it names
  // When it was priced too: a reviewed quote is only sent while fresh (hooks/stocks/useStockTrade.js)
  return { ...best, fees, feesUsd: feeUsd, forAccount: getAddress(fromAddress), fromAmount: String(fromAmount), quotedAt: Date.now() }
}
