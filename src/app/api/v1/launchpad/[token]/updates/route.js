import { after } from 'next/server'
import { listUpdates, publishUpdate, removeUpdate, retentionActor, retentionLaunch } from '@/lib/launchpad/retention'
import { deliverRetentionEvents } from '@/lib/launchpad/retentionDelivery'
import { fail, ok } from '@/lib/launchpad/respond'
import { VerifyError } from '@/lib/launchpad/verify'

export const runtime = 'nodejs'
const noStore = { headers: { 'Cache-Control': 'no-store' } }

export async function GET(request, { params }) {
  try {
    const launch = await retentionLaunch(params)
    const before = new URL(request.url).searchParams.get('before') || ''
    if (before && !/^[1-9]\d{0,18}$/.test(before)) throw new VerifyError('Invalid update cursor')
    return ok(await listUpdates(launch.token, before), noStore)
  } catch (error) {
    return fail(error)
  }
}

export async function POST(request, { params }) {
  try {
    const actor = await retentionActor(request)
    const launch = await retentionLaunch(params)
    const result = await publishUpdate(launch, actor, await request.json().catch(() => null))
    after(async () => {
      await deliverRetentionEvents({ token: launch.token }).catch((error) => console.error('[launchpad updates delivery]', error.message))
    })
    return ok(result, { ...noStore, status: 201 })
  } catch (error) {
    return fail(error)
  }
}

export async function DELETE(request, { params }) {
  try {
    const actor = await retentionActor(request)
    const launch = await retentionLaunch(params)
    const body = await request.json().catch(() => null)
    return ok(await removeUpdate(launch, actor, body?.id), noStore)
  } catch (error) {
    return fail(error)
  }
}
