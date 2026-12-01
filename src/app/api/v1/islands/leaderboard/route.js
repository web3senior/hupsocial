/**
 * @file api/v1/islands/leaderboard/route.js
 * @description The weekly treasure leaderboard: this week's top diggers, your own rank (with the chat
 * sign-in token), and last week's champion. Reading it also pays last week's prizes, once.
 */

import pool from '@/lib/db'
import { chatAddressFromRequest } from '@/lib/chatSession'
import { readLeaderboard } from '@/lib/islandDig'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    return ok(await readLeaderboard(pool, chatAddressFromRequest(request)))
  } catch (error) {
    return fail(error, 'ISLAND_LEADERBOARD_ERROR', 'Could not load the leaderboard')
  }
}
