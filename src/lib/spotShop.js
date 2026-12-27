/**
 * @file lib/spotShop.js
 * @description Selling spots in a Featured row (lib/coinShop.js): for apps (lib/appFeatures.js) and for
 * songs (lib/music/spots.js). Server-only.
 */

import { SPOT } from '@/config/spots'
import { createCoinShop } from '@/lib/coinShop'

const DAY_S = 24 * 60 * 60

/**
 * @param {object} shop
 * @param {string} shop.purpose What its transfers paid for, in `treasury_receipts`.
 * @param {() => string|undefined} shop.treasury Where the money goes. Empty keeps the shop closed.
 * @param {string} shop.things The table with what can have a spot. Its `featured_until` is what was bought.
 * @param {string} shop.orders The table with the orders.
 * @param {string} shop.idColumn The column of `orders` that says what the spot is for.
 * @param {(body: object) => Promise<{id: number, owner: string}>} shop.find What a quote is asked for.
 *   Throws a PaymentError when it can't have a spot, or not from this buyer.
 */
export const createSpotShop = ({ purpose, treasury, things, orders, idColumn, find }) => {
  const shop = createCoinShop({ purpose, treasury, orders, closed: 'Featured spots aren’t on sale here yet.' })

  /** @param {{buyer: string, chainId: number}} body And what `find` goes by. */
  const quote = async (body) => {
    const { id, owner } = await find(body ?? {})
    return shop.open({ buyer: owner, chainId: body.chainId, priceUsd: SPOT.priceUsd, columns: { [idColumn]: id, days: SPOT.days } })
  }

  /**
   * Adds the days of a paid order to the spot.
   * @param {{orderId: string, txHash: string}} body
   * @returns {Promise<{id: number, featuredUntil: number}>}
   */
  const confirm = async (body) => {
    const order = await shop.settle(body, async (db, { id, days, [idColumn]: thingId }) => {
      const at = Math.floor(Date.now() / 1000)
      await db.execute(`UPDATE ${things} SET featured_until = GREATEST(COALESCE(featured_until, 0), ?) + ? WHERE id = ?`, [at, days * DAY_S, thingId])
      await db.execute(`UPDATE ${orders} o JOIN ${things} t ON t.id = o.${idColumn} SET o.featured_until = t.featured_until WHERE o.id = ?`, [id])
    })
    return { id: order[idColumn], featuredUntil: order.featured_until }
  }

  return { isOpen: shop.isOpen, readOffer: shop.readOffer, quote, confirm }
}
