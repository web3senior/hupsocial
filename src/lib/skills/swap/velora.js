/**
 * @file lib/skills/swap/velora.js
 * @description Velora (ParaSwap) as a Smart Swap source. Hup's fee goes in as the partner fee,
 * which Velora takes from the output: destAmount is already net of it (checked 2026-11-17, a 25 bps
 * partner fee lowered destAmount by 0.025%). Server-only.
 */

import { getAddress } from 'viem'

const VELORA = 'https://api.paraswap.io'
const FETCH_TIMEOUT_MS = 4000

/** Chains Velora's live API answered on 2026-11-17. */
export const VELORA_CHAINS = new Set([1, 56, 137, 8453, 42161, 43114])

const numberOr = (value) => (Number.isFinite(Number(value)) ? Number(value) : null)

/**
 * @param {{chainId: number, fromToken: string, toToken: string, amount: string, fromAddress: string|null,
 *   slippage: number, fee: {bps: number, recipient: string}|null, fromDecimals: number, toDecimals: number}} input
 * @returns {Promise<object|null>}
 */
export const quoteVelora = async ({ chainId, fromToken, toToken, amount, fromAddress, slippage, fee, fromDecimals, toDecimals }) => {
  if (!VELORA_CHAINS.has(chainId) || fromDecimals == null || toDecimals == null) return null

  const params = new URLSearchParams({
    srcToken: fromToken,
    destToken: toToken,
    amount,
    srcDecimals: String(fromDecimals),
    destDecimals: String(toDecimals),
    side: 'SELL',
    network: String(chainId),
    partner: 'hup',
    version: '6.2',
  })
  if (fromAddress) params.set('userAddress', fromAddress)
  if (fee) {
    params.set('partnerAddress', getAddress(fee.recipient))
    params.set('partnerFeeBps', String(fee.bps))
  }
  const priced = await fetch(`${VELORA}/prices?${params}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  const route = (await priced.json().catch(() => null))?.priceRoute
  if (!priced.ok || !route?.destAmount) return null

  const inUsd = numberOr(route.srcUSD)
  const outUsd = numberOr(route.destUSD)
  const quote = {
    source: 'velora',
    tool: 'Velora',
    toAmount: String(route.destAmount),
    toAmountUsd: outUsd,
    gasUsd: numberOr(route.gasCostUSD),
    priceImpact: inUsd && outUsd !== null ? Math.max(0, 1 - outUsd / inUsd) : null,
    approvalAddress: route.tokenTransferProxy ? getAddress(route.tokenTransferProxy) : null,
    transaction: null,
  }
  if (!fromAddress) return quote

  const body = {
    srcToken: route.srcToken,
    destToken: route.destToken,
    srcAmount: route.srcAmount,
    srcDecimals: fromDecimals,
    destDecimals: toDecimals,
    slippage: Math.round(slippage * 10_000),
    priceRoute: route,
    userAddress: fromAddress,
    partner: 'hup',
    ...(fee ? { partnerAddress: getAddress(fee.recipient), partnerFeeBps: fee.bps } : {}),
  }
  // ignoreChecks: Velora would otherwise refuse a wallet that has not approved yet; Smart Swap
  // reports the approval itself and simulates when it can
  const built = await fetch(`${VELORA}/transactions/${chainId}?ignoreChecks=true`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  const tx = await built.json().catch(() => null)
  if (!built.ok || !tx?.data || !tx.to) return null

  return { ...quote, transaction: { to: getAddress(tx.to), data: tx.data, value: BigInt(tx.value ?? 0).toString(), chainId } }
}
