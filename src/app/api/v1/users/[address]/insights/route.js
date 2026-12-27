/**
 * @file api/v1/users/[address]/insights/route.js
 * @description One account's insights over a period: what its posts and profile got against the
 * period before, followers over time, its best posts, and who shows up and when. Days and hours
 * are worked out in the time zone the reader asks for (`tz`), so "today" is their today.
 *
 * Answers anyone who has the address, as profiles do, so it only ever returns counts and what is
 * already public. Who looked at a post or a profile, and who unfollowed, is never named.
 */

import { NextResponse } from 'next/server'
import { isWalletAddress, normalizeAddress } from '@/lib/address'
import { readTimeZone } from '@/lib/insights/insightsMath'
import { DEFAULT_INSIGHTS_PERIOD, findInsightsPeriod, isPremiumPeriod } from '@/lib/insights/periods'
import { readInsights } from '@/lib/insights/readInsights'
import { readPremium } from '@/lib/premiumServer'

export const runtime = 'nodejs'

export async function GET(request, { params }) {
  try {
    const { address } = await params
    const { searchParams } = new URL(request.url)

    const wallet = normalizeAddress(address)
    if (!isWalletAddress(wallet)) {
      return NextResponse.json({ success: false, error: 'Invalid profile address' }, { status: 400 })
    }

    /* The long periods are a premium perk. Shortened rather than refused: a menu that has drifted
       out of step with a lapsed subscription should still answer with a chart, and the flag on
       the response is what lets the page say why it is shorter than what was asked for. */
    const asked = findInsightsPeriod(searchParams.get('period'))
    const clamped = isPremiumPeriod(asked) && !(await readPremium(wallet).catch(() => null))?.premium
    const period = clamped ? findInsightsPeriod(DEFAULT_INSIGHTS_PERIOD) : asked

    const data = await readInsights({
      wallet,
      days: period.days,
      step: period.step,
      timeZone: readTimeZone(searchParams.get('tz')),
    })

    return NextResponse.json({
      success: true,
      data,
      meta: { days: period.days, requested_days: asked.days, clamped },
    })
  } catch (error) {
    console.error('[INSIGHTS_FETCH_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 })
  }
}
