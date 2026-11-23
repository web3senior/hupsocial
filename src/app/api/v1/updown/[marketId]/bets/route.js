/**
 * @file api/v1/updown/[marketId]/bets/route.js
 * @description GET every bet on one Up or Down market since HupUpDown 2.0.0 went live, newest
 * first. ?limit (default 500, max 1000). Read from the chain by lib/updown/profits.js and topped up
 * at most every 30 seconds; the market page merges the live chain tail on top.
 */
import { marketBets } from '@/lib/updown/profits'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, limitFrom, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request, { params }) {
  try {
    const { marketId } = await params
    const id = Number(marketId)
    if (!Number.isSafeInteger(id) || id <= 0) throw new VerifyError('marketId must be a positive integer')
    const { searchParams } = new URL(request.url)
    const bets = await marketBets(id, limitFrom(searchParams, 500, 1000))
    return ok({ bets }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return fail(error)
  }
}
