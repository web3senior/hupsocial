/**
 * @file app/api/v1/tokenize/mine/route.js
 * @description A wallet's tokenized drops (V2 collections), read from each network's Drops engine.
 * Public: drop records are public onchain, and this only filters them by creator.
 */

import { isAddress } from 'viem'
import { listCreatorTokens } from '@/lib/tokenize/mine'
import { fail, ok } from '@/lib/stocks/http'

export const runtime = 'nodejs'

export async function GET(request) {
  const creator = new URL(request.url).searchParams.get('creator') ?? ''
  if (!isAddress(creator)) return fail('Pass a creator wallet')
  try {
    return ok({ tokens: await listCreatorTokens(creator) }, { headers: { 'Cache-Control': 'private, max-age=15' } })
  } catch (error) {
    console.error('[tokenize] mine failed:', error?.message)
    return fail('Your tokens could not be loaded right now', 503)
  }
}
