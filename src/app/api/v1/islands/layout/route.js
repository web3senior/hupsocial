/**
 * @file api/v1/islands/layout/route.js
 * @description Saves what stands on a plot, and its name, from the plot owner's signature
 * (lib/islandLayout.js's message). The owner's agent drafts layouts as cards; approving one comes
 * here the same way.
 */

import pool from '@/lib/db'
import { saveIslandLayout } from '@/lib/islandShop'
import { verifyWalletSignature } from '@/lib/walletSignature'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return ok(await saveIslandLayout(pool, await request.json().catch(() => null), verifyWalletSignature))
  } catch (error) {
    return fail(error, 'ISLAND_LAYOUT_ERROR', 'Could not save that plot')
  }
}
