/**
 * @file api/v1/admin/island-ads/route.js
 * @description Billboard ads for the admin, behind the admin pass (lib/adminPassServer.js). GET:
 * every paid ad, newest first, with the weekly price and totals. POST `{ action: 'price', usd }`
 * sets the weekly price; `{ action: 'approve', id }` puts an ad on the billboard for its weeks;
 * `{ action: 'reject', id, note }` turns one down (or takes a running one off) and frees its weeks;
 * `{ action: 'refunded', id, txHash }` records the refund of a rejected ad.
 */

import pool from '@/lib/db'
import { hasAdminPass } from '@/lib/adminPassServer'
import { listAdsForAdmin, markAdRefunded, reviewAd, setAdPrice } from '@/lib/islandAds'
import { IslandError } from '@/lib/islandShop'
import { fail, ok } from '../../islands/_respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    return ok(await listAdsForAdmin(pool))
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_ADS_ERROR', 'Could not load the ads')
  }
}

export async function POST(request) {
  try {
    if (!(await hasAdminPass(request))) throw new IslandError('Admin pass required', 401)
    const body = await request.json().catch(() => null)
    if (body?.action === 'price') await setAdPrice(pool, body.usd)
    else if (body?.action === 'approve') await reviewAd(pool, { id: body.id, approve: true })
    else if (body?.action === 'reject') await reviewAd(pool, { id: body.id, approve: false, note: body.note })
    else if (body?.action === 'refunded') await markAdRefunded(pool, { id: body.id, txHash: body.txHash })
    else throw new IslandError('Unknown action')
    return ok(await listAdsForAdmin(pool))
  } catch (error) {
    return fail(error, 'ADMIN_ISLAND_ADS_ERROR', 'Could not save that')
  }
}
