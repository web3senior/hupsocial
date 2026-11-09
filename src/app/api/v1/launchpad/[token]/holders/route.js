/**
 * @file api/v1/launchpad/[token]/holders/route.js
 * @description Who holds a coin, across chains, ranked by size. Each request first catches every
 * launched chain up on the token's Transfer events (lib/launchpad/holders.js), up to its `safe` block, then
 * ranks what is recorded. Nothing here comes from a browser.
 */

import { getAddress, isAddress } from 'viem'
import { listHolders, syncChainHolders } from '@/lib/launchpad/holders'
import { getLaunch } from '@/lib/launchpad/launches'
import { syncLaunchChains } from '@/lib/launchpad/launchSync'
import { VerifyError } from '@/lib/launchpad/verify'
import { fail, limitFrom, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

export async function GET(request, { params }) {
  try {
    const { token } = await params
    if (!isAddress(token)) throw new VerifyError('Not an address')
    let launch = await getLaunch(getAddress(token))
    if (!launch) throw new VerifyError('No launch at this address', 404)
    if (await syncLaunchChains(launch)) launch = await getLaunch(launch.token)

    const synced = await Promise.all(launch.chains.map(async (chain) => [chain.chainKey, await syncChainHolders(launch.token, chain)]))
    const { searchParams } = new URL(request.url)
    const offset = Math.max(Number.parseInt(searchParams.get('offset') || '0', 10) || 0, 0)
    const result = await listHolders(launch, { limit: limitFrom(searchParams, 50), offset })

    return ok({
      ...result,
      // The block each chain's balances stand at; null where that chain was busy or unreadable this time
      syncedTo: Object.fromEntries(synced.map(([key, block]) => [key, block == null ? null : block.toString()])),
    })
  } catch (error) {
    return fail(error)
  }
}
