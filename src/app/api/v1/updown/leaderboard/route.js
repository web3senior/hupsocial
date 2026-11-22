/**
 * @file api/v1/updown/leaderboard/route.js
 * @description GET the wallets that made the most from Up or Down, most profit first.
 *
 * ?period=1d | 7d | 30d | all (default 7d), ?limit (default 20, max 50). Worked out from the chain
 * by lib/updown/profits.js and refreshed at most every 30 seconds.
 */
import { PERIODS, profitStandings } from '@/lib/updown/profits'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, limitFrom, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const period = searchParams.get('period') || '7d'
    if (!(period in PERIODS)) throw new VerifyError('period must be 1d, 7d, 30d or all')
    const data = await profitStandings(period, limitFrom(searchParams, 20, 50))
    return ok(data, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return fail(error)
  }
}
