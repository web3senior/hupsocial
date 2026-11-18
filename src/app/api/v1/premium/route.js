/**
 * @file api/v1/premium/route.js
 * @description Everything the /premium page needs in one request: the dollar price list, the
 * chains whose coin pays for it with each coin's USD price, the connected wallet's standing and
 * its purchase history.
 *
 * Premium is sold offchain (lib/premiumShop.js), so the price is one dollar figure per plan and
 * the coin amount on each chain is only an estimate here. The quote route fixes the exact amount
 * when the buyer commits to a chain.
 */
import { NextResponse } from 'next/server'
import { nativePricesFor } from '@/lib/fundServer'
import { premiumIsLive, premiumPaymentChains, readPlans, readPremium, readPremiumSpotlight, readPurchases } from '@/lib/premiumServer'

export const runtime = 'nodejs'

export async function GET(request) {
  try {
    const address = request.nextUrl.searchParams.get('address')
    const chainIds = premiumPaymentChains().map((chain) => chain.id)

    const [plans, status, purchases, spotlight] = await Promise.all([
      readPlans(),
      address ? readPremium(address) : Promise.resolve(null),
      address ? readPurchases(address) : Promise.resolve([]),
      readPremiumSpotlight(address),
    ])

    /* Live only when there is somewhere to pay and something to sell. Standing is returned either
       way: a subscriber keeps their perks on a deployment whose sale is closed. A 200 with
       live:false lets the page say so plainly, where a 404 would read as a broken route. */
    const live = premiumIsLive() && plans.some((plan) => plan.enabled)
    const prices = live ? await nativePricesFor(chainIds) : {}

    return NextResponse.json({
      success: true,
      data: {
        live,
        plans,
        prices,
        status,
        purchases,
        /* A current subscriber with a handle, for the profile nudge to name. */
        spotlight,
        meta: { chains: chainIds },
      },
    })
  } catch (error) {
    console.error('[GET_PREMIUM_ERROR]:', error.message)
    return NextResponse.json({ success: false, error: 'Server error' }, { status: 500 })
  }
}
