import { listTrendingLaunches } from '@/lib/launchpad/launches'
import { fail, limitFrom, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url)
    return ok(await listTrendingLaunches({ limit: limitFrom(searchParams, 12, 20) }))
  } catch (error) {
    return fail(error)
  }
}
