import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { listLaunches } from '@/lib/launchpad/launches'
import { retentionActor } from '@/lib/launchpad/retention'
import { fail, limitFrom, ok } from '@/lib/launchpad/respond'
import { VerifyError } from '@/lib/launchpad/verify'

export const runtime = 'nodejs'

export async function GET(request) {
  try {
    const actor = await retentionActor(request)
    const { searchParams } = new URL(request.url)
    const limit = limitFrom(searchParams, 24, 48)
    const page = Math.min(Math.max(Number.parseInt(searchParams.get('page') || '1', 10) || 1, 1), 1000)
    const chain = searchParams.get('chain') || undefined
    if (chain && !Object.hasOwn(LAUNCH_CHAINS, chain)) throw new VerifyError('Unknown launch chain')
    const launches = await listLaunches({ followingUserId: actor.id, chain, sort: 'new', limit: limit + 1, offset: (page - 1) * limit })
    return ok({ launches: launches.slice(0, limit), hasMore: launches.length > limit }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    return fail(error)
  }
}
