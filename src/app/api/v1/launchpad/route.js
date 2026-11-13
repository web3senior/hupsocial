/**
 * @file api/v1/launchpad/route.js
 * @description GET lists launches: `sort` is new (default), top (most trades) or active (latest
 * trade); `creator` narrows to one wallet and `chain` (a LAUNCH_CHAINS key) to coins live there;
 * `limit` and `offset` page through the result.
 * POST records a launch once its transaction confirms: the params must reproduce the token address
 * and the factory must know it on at least one chain. Posting again after another chain's launch
 * flips that chain from waiting to launched.
 */

import { getAddress, isAddress } from 'viem'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { isOwnImageUrl } from '@/lib/launchpad/images'
import { LAUNCH_SORTS, listLaunches, saveLaunch } from '@/lib/launchpad/launches'
import { VerifyError, verifyLaunch } from '@/lib/launchpad/verify'
import { fail, limitFrom, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    const creator = searchParams.get('creator')
    const sort = searchParams.get('sort') || 'new'
    const chain = searchParams.get('chain')
    if (creator && !isAddress(creator)) throw new VerifyError('creator must be an address')
    if (!LAUNCH_SORTS[sort]) throw new VerifyError(`sort must be one of ${Object.keys(LAUNCH_SORTS).join(', ')}`)
    if (chain && !LAUNCH_CHAINS[chain]) throw new VerifyError('chain must be a launch chain')
    // The directory's "Show more" pages through with offset; anything unreadable starts at the top
    const offset = Math.max(Number.parseInt(searchParams.get('offset') || '0', 10) || 0, 0)
    return ok(
      await listLaunches({ limit: limitFrom(searchParams, 24), offset, creator: creator ? getAddress(creator) : undefined, sort, chain: chain || undefined }),
    )
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null)
    if (!body) throw new VerifyError('Expected a JSON body')
    const verified = await verifyLaunch(body)
    const description = typeof body.description === 'string' ? body.description.trim().slice(0, 500) || null : null
    // Only a picture pinned through our own upload route: never an arbitrary link from a browser
    const imageUrl = isOwnImageUrl(body.imageUrl) ? body.imageUrl : null
    await saveLaunch(verified, { description, imageUrl })
    return ok({ token: verified.launch.token, chains: verified.chains.map(({ chainKey, status }) => ({ chainKey, status })) })
  } catch (error) {
    return fail(error)
  }
}
