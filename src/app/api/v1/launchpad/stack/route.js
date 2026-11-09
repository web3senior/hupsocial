/**
 * @file api/v1/launchpad/stack/route.js
 * @description Whether the launch factory is placed on each launch chain. Read-only: the app never
 * deploys anything on its own — the stack is placed from /admin/launchpad with the deployer's own wallet.
 */

import { readStack } from '@/lib/launchpad/market'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    return ok(await readStack())
  } catch (error) {
    return fail(error)
  }
}
