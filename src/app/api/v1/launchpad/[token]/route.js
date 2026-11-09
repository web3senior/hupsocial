/**
 * @file api/v1/launchpad/[token]/route.js
 * @description One launch with its chains and recent trades.
 */

import { getAddress, isAddress } from 'viem'
import { getLaunch, listTrades } from '@/lib/launchpad/launches'
import { syncLaunchChains } from '@/lib/launchpad/launchSync'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

export async function GET(_request, { params }) {
  try {
    const { token } = await params
    if (!isAddress(token)) throw new VerifyError('Not an address')
    let launch = await getLaunch(getAddress(token))
    if (!launch) throw new VerifyError('No launch at this address', 404)
    if (await syncLaunchChains(launch)) launch = await getLaunch(launch.token)
    return ok({ ...launch, trades: await listTrades({ token: launch.token, limit: 50 }) })
  } catch (error) {
    return fail(error)
  }
}
