import { timingSafeEqual } from 'node:crypto'
import { runRetentionWorker } from '@/lib/launchpad/retentionDelivery'
import { fail, ok } from '@/lib/launchpad/respond'
import { VerifyError } from '@/lib/launchpad/verify'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    const secret = process.env.LAUNCHPAD_ALERT_SECRET
    if (!secret) throw new VerifyError('The launchpad alert worker is not configured', 503)
    const actual = Buffer.from(request.headers.get('authorization') || '')
    const expected = Buffer.from(`Bearer ${secret}`)
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new VerifyError('Unauthorized', 401)
    return ok(await runRetentionWorker(), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return fail(error)
  }
}
