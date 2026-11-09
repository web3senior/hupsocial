/**
 * @file api/v1/launchpad/pairs/route.js
 * @description GET lists the tokenized stocks a coin can pair with (launchpad_pairs), per chain,
 * enabled or not. Public: it is the same list every launch page shows.
 */

import { listStocks } from '@/lib/launchpad/pairList'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    return ok(await listStocks())
  } catch (error) {
    return fail(error)
  }
}
