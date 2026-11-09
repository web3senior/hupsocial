/**
 * @file api/v1/launchpad/[token]/chart/route.js
 * @description One coin's trade history for its chart: every recorded trade, oldest first, each
 * with its chain, so the page can draw one market per chain or lay them over each other.
 */

import { getAddress, isAddress } from 'viem'
import { listChartTrades } from '@/lib/launchpad/launches'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

export async function GET(_request, { params }) {
  try {
    const { token } = await params
    if (!isAddress(token)) throw new VerifyError('Not an address')
    return ok(await listChartTrades(getAddress(token)))
  } catch (error) {
    return fail(error)
  }
}
