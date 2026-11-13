/**
 * @file api/v1/launchpad/stats/route.js
 * @description Counts for the home page.
 */

import { stats } from '@/lib/launchpad/launches'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// stats() values every coin with a subquery each, and every open home page polls it once a minute.
// One answer per half minute serves them all; a failed read is not kept, so the next call retries.
const TTL_MS = 30_000
let cached = { at: 0, value: null }

async function cachedStats() {
  if (cached.value && Date.now() - cached.at < TTL_MS) return cached.value
  const value = stats()
  cached = { at: Date.now(), value }
  value.catch(() => {
    if (cached.value === value) cached = { at: 0, value: null }
  })
  return value
}

export async function GET() {
  try {
    return ok(await cachedStats())
  } catch (error) {
    return fail(error)
  }
}
