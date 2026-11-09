/**
 * @file api/v1/launchpad/pair-prices/route.js
 * @description GET the USD price of every pair a coin can trade against (ETH and the listed
 * stocks), keyed by pair address. A price that cannot be read is null.
 */

import { pairUsdPrices } from '@/lib/launchpad/pairPrices'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

export async function GET() {
  try {
    return ok(await pairUsdPrices(), { headers: { 'cache-control': 'public, max-age=60' } })
  } catch (error) {
    return fail(error)
  }
}
