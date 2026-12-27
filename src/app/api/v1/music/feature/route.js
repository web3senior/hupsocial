/**
 * @file api/v1/music/feature/route.js
 * @description Spots in the Featured row of Music: GET says whether they are on sale and what each coin that
 * pays for one is worth. POST { songId, buyer, chainId } opens an order. That is unsigned, because a quote
 * moves nothing. The transfer that pays it is what proves who bought.
 */

import { failFrom, ok, readBody } from '@/lib/music/http'
import { quoteSpot, readSpotOffer } from '@/lib/music/spots'

export const runtime = 'nodejs'

export async function GET() {
  try {
    return ok(await readSpotOffer())
  } catch (error) {
    return failFrom(error, 'FEATURE_OFFER')
  }
}

export async function POST(request) {
  try {
    return ok(await quoteSpot(await readBody(request)))
  } catch (error) {
    return failFrom(error, 'FEATURE_QUOTE')
  }
}
