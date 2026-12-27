/**
 * @file api/v1/music/feature/confirm/route.js
 * @description Adds the days once the transfer that pays for a spot checks out: { orderId, txHash }. Safe to
 * repeat.
 */

import { failFrom, ok, readBody } from '@/lib/music/http'
import { confirmSpot } from '@/lib/music/spots'

export const runtime = 'nodejs'

export async function POST(request) {
  try {
    return ok(await confirmSpot(await readBody(request)))
  } catch (error) {
    return failFrom(error, 'FEATURE_PAYMENT')
  }
}
