/**
 * @file api/v1/launchpad/stats/route.js
 * @description Counts for the home page.
 */

import { stats } from '@/lib/launchpad/launches'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    return ok(await stats())
  } catch (error) {
    return fail(error)
  }
}
