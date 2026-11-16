/**
 * @file app/api/v1/stocks/fees/route.js
 * @description Hup's stock trading fee per chain, as each HupStockRouter has it set (lib/stocks/fees.js).
 *
 * GET                 { fees: { [chainId]: { router, bps, recipient, owner, live } } }
 * GET ?fresh=1        the same, read from the chain now rather than from the two-minute cache
 *                     (what /admin asks for right after changing the fee)
 */

import { forgetRouterFees, readRouterFees } from '@/lib/stocks/fees'
import { ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

export async function GET(request) {
  if (new URL(request.url).searchParams.get('fresh') === '1') forgetRouterFees()
  return ok({ fees: await readRouterFees() }, { headers: { 'Cache-Control': 'no-store' } })
}
