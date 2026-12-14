/**
 * @file api/v1/islands/leaderboard/route.js
 * @description The all-time treasure leaderboard: the top diggers by points from every week, your
 * own rank (with the chat sign-in token), and the champion (the #1, who wears the crown). No prizes.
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
