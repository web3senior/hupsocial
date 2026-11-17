/**
 * @file api/v1/updown/leaderboard/route.js
 * @description GET the Up or Down monthly pot: its size, the standings and any payouts recorded.
 *
 * ?month=current (default), previous, or YYYY-MM. Worked out from the chain by
 * lib/updown/leaderboard.js; the current month refreshes every 30 seconds, closed months are kept.
 */
import { MIN_ROUNDS, POT_SHARE_BPS, PRIZE_SPLIT, monthStartOf, parseMonthKey, previousMonthStart } from '@/config/updownPot'
import { monthPayouts, monthlyStandings } from '@/lib/updown/leaderboard'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const param = new URL(request.url).searchParams.get('month') || 'current'
    const current = monthStartOf(Date.now())
    const start = param === 'current' ? current : param === 'previous' ? previousMonthStart(Date.now()) : parseMonthKey(param)
    if (start === null) throw new VerifyError('month must be current, previous or YYYY-MM')
    if (start > current) throw new VerifyError('That month has not started')

    const standings = await monthlyStandings(start)
    const payouts = await monthPayouts(standings.month)
    return ok(
      { ...standings, payouts, rules: { potShareBps: POT_SHARE_BPS, split: PRIZE_SPLIT, minRounds: MIN_ROUNDS } },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error) {
    return fail(error)
  }
}
