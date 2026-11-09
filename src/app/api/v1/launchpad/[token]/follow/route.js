import { followState, retentionActor, retentionLaunch, setFollow } from '@/lib/launchpad/retention'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
const privateResponse = { headers: { 'Cache-Control': 'private, no-store' } }

export async function GET(request, { params }) {
  try {
    const launch = await retentionLaunch(params)
    const actor = request.headers.has('authorization') ? await retentionActor(request) : null
    return ok(await followState(launch.token, actor?.id), privateResponse)
  } catch (error) {
    return fail(error)
  }
}

export async function PUT(request, { params }) {
  try {
    const actor = await retentionActor(request)
    const launch = await retentionLaunch(params)
    return ok(await setFollow(launch.token, actor, await request.json().catch(() => null)), privateResponse)
  } catch (error) {
    return fail(error)
  }
}
