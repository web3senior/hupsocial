/**
 * @file api/v1/music/artists/[id]/earnings/route.js
 * @description GET: the tips an artist got, for the wallet that made it.
 */

import pool from '@/lib/db'
import { failFrom, ok, requireWallet } from '@/lib/music/http'
import { readTips } from '@/lib/music/tips'

export const runtime = 'nodejs'

export async function GET(request, { params }) {
  try {
    return ok(await readTips(pool, requireWallet(request), (await params).id))
  } catch (error) {
    return failFrom(error, 'EARNINGS')
  }
}
