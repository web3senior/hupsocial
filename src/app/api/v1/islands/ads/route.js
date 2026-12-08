/**
 * @file api/v1/islands/ads/route.js
 * @description The beach billboard's ads (lib/islandAds.js). GET `?wallet=0x…`: the ad running this
 * week, the weekly price, which bookable weeks are taken, and that wallet's paid ads. POST
 * `{ buyer, title, image, link, weeks }`: saves an ad as a draft, to buy through the island shop's
 * quote with kind 'ad'.
 */

import pool from '@/lib/db'
import { createAdDraft, readAdBoard } from '@/lib/islandAds'
import { fail, ok } from '../_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    return ok(await readAdBoard(pool, new URL(request.url).searchParams.get('wallet')))
  } catch (error) {
    return fail(error, 'ISLAND_ADS_ERROR', 'Could not load the billboard')
  }
}

export async function POST(request) {
  try {
    return ok(await createAdDraft(pool, await request.json().catch(() => null)))
  } catch (error) {
    return fail(error, 'ISLAND_ADS_ERROR', 'Could not save that ad')
  }
}
