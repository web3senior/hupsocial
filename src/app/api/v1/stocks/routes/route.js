/**
 * @file app/api/v1/stocks/routes/route.js
 * @description The direct Aerodrome paths for one stock trade, for the browser to quote through
 * HupStockRouter (lib/stocks/pools.js). Public, and only for trades between an issuer's
 * stablecoin and one of its listed stocks, so it can't be used to map arbitrary pools.
 *
 * GET ?chainId=8453&tokenIn=0x..&tokenOut=0x..  ->  { router, paths: [{ tokens, tickSpacings }], fee: { bps, recipient } }
 * The fee is the router's own, read onchain (lib/stocks/fees.js), for the KyberSwap route to charge alike.
 */

import { getAddress, isAddress, isAddressEqual } from 'viem'
import { issuerByChain } from '@/config/stocks'
import { findPaths } from '@/lib/stocks/pools'
import { readRouterFee } from '@/lib/stocks/fees'
import { universeByAddress } from '@/lib/stocks/universe'
import { fail, ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

// Short: the response carries the fee, which /admin can change
const CACHE_CONTROL = 'public, max-age=60, s-maxage=60, stale-while-revalidate=120'

export async function GET(request) {
  const params = new URL(request.url).searchParams
  const issuer = issuerByChain(params.get('chainId'))
  const tokenIn = params.get('tokenIn')
  const tokenOut = params.get('tokenOut')
  if (!issuer || !isAddress(tokenIn ?? '') || !isAddress(tokenOut ?? '')) return fail('Unknown trade', 400)

  try {
    const cash = getAddress(issuer.cash.address)
    const stock = isAddressEqual(tokenIn, cash) ? getAddress(tokenOut) : isAddressEqual(tokenOut, cash) ? getAddress(tokenIn) : null
    if (!stock || !(await universeByAddress(issuer.key)).has(stock)) return fail('Only trades between the stablecoin and a listed stock', 400)

    const [paths, fee] = await Promise.all([findPaths(issuer.chainId, tokenIn, tokenOut), readRouterFee(issuer.chainId)])
    return ok({ router: issuer.router?.address || null, paths, fee: { bps: fee.bps, recipient: fee.recipient } }, { headers: { 'Cache-Control': CACHE_CONTROL } })
  } catch (error) {
    console.error('[stocks] route lookup failed:', error?.message)
    // No direct path is not an error for the trader: the browser falls back to KyberSwap. In
    // development the reason rides along, since the server log isn't always in view.
    const fee = await readRouterFee(issuer.chainId).catch(() => null)
    return ok({
      router: issuer.router?.address || null,
      paths: [],
      fee: fee ? { bps: fee.bps, recipient: fee.recipient } : null,
      ...(process.env.NODE_ENV !== 'production' && { reason: error?.message }),
    })
  }
}
