/**
 * @file lib/skills/swap/jupiter.js
 * @description Jupiter as the Smart Swap source on Solana. The transaction comes back serialized
 * (base64 VersionedTransaction) for the wallet to sign. No Hup fee on Solana yet: Jupiter's
 * platform fee needs a fee token account per output mint, which Hup does not run. Server-only.
 */

import { SOLANA_MAINNET_ID } from '@/config/solana'

const JUPITER_QUOTE = 'https://lite-api.jup.ag/swap/v1/quote'
const JUPITER_SWAP = 'https://lite-api.jup.ag/swap/v1/swap'
const FETCH_TIMEOUT_MS = 3000

/**
 * @param {{fromToken: string, toToken: string, amount: string, fromAddress: string|null, slippage: number}} input
 * @returns {Promise<object|null>}
 */
export const quoteJupiter = async ({ fromToken, toToken, amount, fromAddress, slippage }) => {
  const slippageBps = Math.round(slippage * 10_000)
  const params = new URLSearchParams({ inputMint: fromToken, outputMint: toToken, amount, slippageBps: String(slippageBps) })
  const priced = await fetch(`${JUPITER_QUOTE}?${params}`, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  const route = await priced.json().catch(() => null)
  if (!priced.ok || !route?.outAmount) return null

  const quote = {
    source: 'jupiter',
    tool: 'Jupiter',
    toAmount: String(route.outAmount),
    toAmountUsd: Number.isFinite(Number(route.swapUsdValue)) ? Number(route.swapUsdValue) : null,
    // Solana fees are a fraction of a cent; the ranking has only this one source anyway
    gasUsd: null,
    priceImpact: Number(route.priceImpactPct) || 0,
    approvalAddress: null,
    transaction: null,
    // Jupiter's own floor, from the slippage it was given
    toAmountMin: route.otherAmountThreshold ? String(route.otherAmountThreshold) : null,
  }
  if (!fromAddress) return quote

  const built = await fetch(JUPITER_SWAP, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quoteResponse: route, userPublicKey: fromAddress, wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  const { swapTransaction } = (await built.json().catch(() => null)) ?? {}
  if (!built.ok || !swapTransaction) return null

  return { ...quote, transaction: { chainId: SOLANA_MAINNET_ID, serialized: swapTransaction, encoding: 'base64' } }
}
