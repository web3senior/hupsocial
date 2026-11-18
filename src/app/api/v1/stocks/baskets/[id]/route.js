/**
 * @file app/api/v1/stocks/baskets/[id]/route.js
 * @description One basket.
 *
 * GET     anyone may read a public basket; the owner also gets holdings, drift and trades
 * PATCH   the owner: { action: 'activate', amountUsd } | { action: 'settings', ... } | { action: 'refresh' }
 * DELETE  the owner archives it
 */

import { getAddress } from 'viem'
import { BASKET_LIMITS, REBALANCE_CADENCES, minLegUsdOf } from '@/config/stocks'
import { minFundingUsd } from '@/lib/stocks/basket'
import { activateBasket, archiveBasket, getBasket, listTrades, publicBasket, updateBasketSettings } from '@/lib/stocks/baskets'
import { readHoldings } from '@/lib/stocks/holdings'
import { researchBasket } from '@/lib/stocks/research'
import { loadUniverse } from '@/lib/stocks/universe'
import { basketDb } from '@/lib/stocks/schema'
import { fail, failFrom, ok, ownedBasket, spendResearch, walletOf } from '@/lib/stocks/http'

export const runtime = 'nodejs'
export const maxDuration = 120

export async function GET(request, { params }) {
  const { id } = await params
  try {
    const basket = await getBasket(id)
    if (!basket || basket.status === 'archived') return fail('Basket not found', 404)
    const wallet = walletOf(request)
    const isOwner = Boolean(wallet && getAddress(basket.owner) === wallet)
    if (!isOwner && !basket.isPublic) return fail('Basket not found', 404)
    if (!isOwner) return ok({ basket: publicBasket(basket), isOwner: false })

    const [position, trades] = await Promise.all([basket.status === 'active' ? readHoldings(basket) : null, listTrades(basket.id)])
    return ok({ basket, isOwner: true, position, trades })
  } catch (error) {
    return failFrom(error, 'read')
  }
}

export async function PATCH(request, { params }) {
  const { id } = await params
  const { basket, error } = await ownedBasket(request, id)
  if (error) return error
  const body = await request.json().catch(() => ({}))

  try {
    if (body.action === 'activate') {
      const amountUsd = Number(body.amountUsd)
      const minLegUsd = minLegUsdOf(basket.issuer)
      const minimum = minFundingUsd(basket.targets, minLegUsd)
      if (!Number.isFinite(amountUsd) || amountUsd < minimum) {
        return fail(`Put in at least $${minimum}, so the smallest holding still comes to a $${minLegUsd} trade`)
      }
      const activated = await activateBasket(basket, Math.round(amountUsd * 100) / 100)
      return ok({ basket: activated })
    }

    if (body.action === 'settings') {
      const bandBps = body.bandBps === undefined ? undefined : Math.min(Math.max(Math.round(Number(body.bandBps)) || 0, BASKET_LIMITS.minBandBps), BASKET_LIMITS.maxBandBps)
      const cadence = REBALANCE_CADENCES.includes(body.cadence) ? body.cadence : undefined
      const addCashUsd = Math.max(0, Math.min(Number(body.addCashUsd) || 0, 1_000_000))
      const isPublic = typeof body.isPublic === 'boolean' ? body.isPublic : undefined
      const name = typeof body.name === 'string' ? body.name.replace(/\s+/g, ' ').trim().slice(0, 80) : undefined
      return ok({ basket: await updateBasketSettings(basket, { isPublic, bandBps, cadence, addCashUsd, name }) })
    }

    // Reads the market again with the same brief and replaces the targets; holdings stay as they
    // are until the owner signs the rebalance this produces
    if (body.action === 'refresh') {
      if (!spendResearch(basket.owner)) return fail('That is enough research for today. Try again tomorrow.', 429)
      const universe = await loadUniverse(basket.issuer)
      const { targets, research } = await researchBasket(basket.brief, universe)
      await basketDb.query('UPDATE stock_baskets SET targets_json = ?, research_json = ? WHERE id = ?', [JSON.stringify(targets), JSON.stringify(research), basket.id])
      return ok({ basket: await getBasket(basket.id) })
    }

    return fail('Unknown action')
  } catch (caught) {
    return failFrom(caught, 'update')
  }
}

export async function DELETE(request, { params }) {
  const { id } = await params
  const { basket, error } = await ownedBasket(request, id)
  if (error) return error
  try {
    await archiveBasket(basket)
    return ok({ archived: true })
  } catch (caught) {
    return failFrom(caught, 'archive')
  }
}
