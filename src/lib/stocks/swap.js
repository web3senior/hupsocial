/**
 * @file lib/stocks/swap.js
 * @description Quotes for stock trades, called from the browser: the direct route through Hup's
 * own router into Aerodrome's pools, or KyberSwap, whichever pays the trader more.
 *
 * Direct: the server lists the Aerodrome paths for the pair (/api/v1/stocks/routes), and each is
 * quoted by HupStockRouter itself with an eth_call, so the price shown comes from the code that
 * will execute the trade. Hup's fee is taken by the router onchain.
 *
 * KyberSwap: called directly, with no aggregator-of-aggregators in between, so no third party
 * fee on top. It reaches the special pools some stocks trade best in (NVDAc and AAPLc on Base,
 * for instance). Hup's fee is the router's own, read onchain by the server (lib/stocks/fees.js):
 * taken inside the swap and paid to the router's fee recipient, always in the stablecoin, from the
 * input on a buy and from the output on a sell.
 *
 * Browser-side like the old LI.FI quotes it replaces: quoting from where the trader is, with no
 * server keys or funds involved. The legs it quotes always pair an issuer's stablecoin with one of
 * its listed stocks (the routes endpoint refuses anything else).
 */

import { encodeFunctionData, getAddress, isAddress, isAddressEqual } from 'viem'
import { readContract } from 'wagmi/actions'
import { config } from '@/config/wagmi'
import { STOCK_TRADE_FEE, issuerByChain } from '@/config/stocks'
import routerAbi from '@/abis/HupStockRouter.json'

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

/**
 * The server's view of the trade: the direct paths to quote, the router, and the fee as the router
 * has it set onchain (/admin changes it). Falls back to config's defaults if the server is down.
 */
const loadRoutes = async ({ chainId, fromToken, toToken }) => {
  try {
    const { data } = await getJson(`/api/v1/stocks/routes?chainId=${chainId}&tokenIn=${fromToken}&tokenOut=${toToken}`)
    return { router: data?.data?.router ?? null, paths: data?.data?.paths ?? [], fee: data?.data?.fee ?? null }
  } catch {
    return { router: null, paths: [], fee: null }
  }
}

/** The direct route: every server-listed path quoted through the router, best first. */
const quoteDirect = async ({ chainId, fromAmount, fromAddress, slippage }, { router, paths }) => {
  if (!router || !isAddress(router) || !paths.length) return null

  const quotes = await Promise.all(
    paths.map(async (path) => {
      try {
        const [amountOut, fee] = await readContract(config, {
          chainId,
          address: router,
          abi: routerAbi,
          functionName: 'quoteExactIn',
          args: [path.tokens, path.tickSpacings, BigInt(fromAmount)],
        })
        return { path, amountOut, fee }
      } catch {
        // A path whose pool can't fill this amount just drops out; KyberSwap still quotes
        return null
      }
    })
  )
  const best = quotes.filter(Boolean).sort((a, b) => (b.amountOut > a.amountOut ? 1 : b.amountOut < a.amountOut ? -1 : 0))[0]
  if (!best || best.amountOut <= 0n) return null

  const minimum = minimumOf(best.amountOut, slippage)
  const deadline = BigInt(Math.floor(Date.now() / 1000) + DEADLINE_SECONDS)
  return {
    route: 'direct',
    tool: best.path.tokens.length > 2 ? 'Aerodrome (2 pools)' : 'Aerodrome pool',
    toAmount: best.amountOut.toString(),
    toAmountMin: minimum.toString(),
    hupFee: best.fee.toString(),
    approvalAddress: getAddress(router),
    transaction: {
      to: getAddress(router),
      data: encodeFunctionData({
        abi: routerAbi,
        functionName: 'swapExactIn',
        args: [best.path.tokens, best.path.tickSpacings, BigInt(fromAmount), minimum, getAddress(fromAddress), deadline],
      }),
      value: '0',
      chainId,
      gasLimit: null,
    },
  }
}

/**
 * KyberSwap: a route, then a built transaction for this trader with the slippage applied. Charged
 * the router's own fee, paid to the router's own recipient, so both routes cost the trader alike.
 */
const quoteKyber = async ({ chainId, fromToken, toToken, fromAmount, fromAddress, slippage, buying }, fee) => {
  const issuer = issuerByChain(chainId)
  if (!issuer?.kyberChain) return null
  const params = new URLSearchParams({ tokenIn: getAddress(fromToken), tokenOut: getAddress(toToken), amountIn: String(fromAmount) })
  // Not when the trader is the fee wallet itself: paying yourself is pointless, and a route that
  // moves the fee from sender to recipient reverts with "sender != recipient" (checked 2026-11-16)
  const charging = fee.bps > 0 && isAddress(fee.recipient ?? '') && !isAddressEqual(fee.recipient, fromAddress)
  // Hup's fee in the stablecoin either way: the input on a buy, the output on a sell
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
  // of the stablecoin in on a buy, or of the gross stablecoin out on a sell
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
    approvalAddress: getAddress(tx.routerAddress),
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
 * The better of the direct route and KyberSwap for one trade, as a transaction to send.
 * @param {{chainId: number, fromToken: string, toToken: string, fromAmount: string, fromAddress: string, slippage?: number}} input
 * @returns {Promise<{route: 'direct'|'kyber', tool: string, toAmount: string, toAmountMin: string, hupFee: string|null, fees: {name: string, usd: number}[], feesUsd: number, approvalAddress: string, transaction: {to: string, data: string, value: string, chainId: number, gasLimit: string|null}}>}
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
    buying: isAddressEqual(fromToken, issuer.cash.address),
  }
  const routes = await loadRoutes(input)
  const fee = routes.fee ?? { bps: STOCK_TRADE_FEE.bps, recipient: STOCK_TRADE_FEE.recipient }
  const [direct, kyber] = await Promise.all([quoteDirect(input, routes).catch(() => null), quoteKyber(input, fee).catch(() => null)])
  const best = [direct, kyber].filter(Boolean).sort((a, b) => (BigInt(b.toAmount) > BigInt(a.toAmount) ? 1 : -1))[0]
  if (!best) throw new Error('No route for this trade right now. Try a smaller amount, or again in a minute.')

  // Hup's fee is always in the stablecoin (USDT on BNB Chain has 18 decimals, the rest 6), so it reads as dollars
  const feeUsd = best.hupFee ? Number(best.hupFee) / 10 ** issuer.cash.decimals : 0
  const fees = feeUsd > 0 ? [{ name: `Hup fee (${fee.bps / 100}%)`, usd: feeUsd }] : []
  // What it was built for, so a reviewed quote is only ever sent by the wallet and amount it names
  // When it was priced too: a reviewed quote is only sent while fresh (hooks/stocks/useStockTrade.js)
  return { ...best, fees, feesUsd: feeUsd, forAccount: getAddress(fromAddress), fromAmount: String(fromAmount), quotedAt: Date.now() }
}
