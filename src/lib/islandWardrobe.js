/**
 * @file lib/islandWardrobe.js
 * @description Hup Island's wardrobe on the server: what each wallet owns (island_wardrobe), pricing
 * a basket of items for lib/islandShop's quote (kind 'wear'), and granting them once the transfer
 * paying for it checks out. Server-only. The catalog is config/islandWardrobe.js.
 *
 * An order can be a gift: bought and paid by one wallet, owned by another (`gift_to`), who's told
 * who it's from. Gift columns need deploy/migrations/20261214-island-gifts.sql; an order for
 * yourself never touches them, so buying keeps working on a deployment without it.
 */

import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { LayoutError } from '@/lib/islandLayout'
import { findWear } from '@/config/islandWardrobe'

// Items in one order at most: a whole outfit, one per slot
const MAX_ITEMS_PER_ORDER = 6
// A gift's note: one line, at most this long
const GIFT_NOTE_MAX = 140
// Control and direction-override characters: nothing to show, and a way to scramble the line
// eslint-disable-next-line no-control-regex
const UNPRINTABLE = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g

/** The wardrobe item ids a wallet owns. */
export async function readOwnedWear(db, address) {
  const owner = normalizeAddress(address)
  if (!isEvmAddress(owner)) return []
  const [rows] = await db.execute('SELECT item_id FROM island_wardrobe WHERE wallet_address = ?', [owner])
  return rows.map((row) => row.item_id).filter((id) => findWear(id))
}

/**
 * The wardrobe for one wallet: the ids it owns. Nothing in the Closet is limited, so that's all.
 * @returns {Promise<{ owned: string[] }>}
 */
export async function readWardrobe(db, address) {
  return { owned: await readOwnedWear(db, address) }
}

/**
 * Who a wear order is a gift for, and the giver's note, from a quote's body; `null` when the buyer
 * keeps it.
 * @param {string} buyer A normalized address.
 * @param {Object} body `{ giftTo?, giftNote? }`.
 * @returns {{ to: string, note: string|null }|null}
 */
export function giftOf(buyer, body) {
  if (body?.giftTo === undefined || body?.giftTo === null || body?.giftTo === '') return null
  const to = normalizeAddress(String(body.giftTo))
  if (!isEvmAddress(to)) throw new LayoutError('Choose who the gift is for')
  if (to === buyer) throw new LayoutError('A gift goes to someone else')
  const note = String(body?.giftNote ?? '').replace(UNPRINTABLE, ' ').replace(/\s+/g, ' ').trim().slice(0, GIFT_NOTE_MAX)
  return { to, note: note || null }
}

/**
 * Prices wardrobe items for whoever will own them (the buyer, or the one a gift is for), refusing
 * ones they own already.
 * @param {Object} db
 * @param {string} buyer A normalized address: who pays.
 * @param {unknown} ids The requested item ids.
 * @param {string} [owner] A normalized address: who will own them, when it's a gift.
 * @returns {Promise<{ priceUsd: number, items: string[] }>}
 */
export async function quoteWear(db, buyer, ids, owner = buyer) {
  const wanted = [...new Set(Array.isArray(ids) ? ids.map(String) : [])]
  if (!wanted.length) throw new LayoutError('Choose something to wear')
  if (wanted.length > MAX_ITEMS_PER_ORDER) throw new LayoutError(`Up to ${MAX_ITEMS_PER_ORDER} items at a time`)
  const items = wanted.map(findWear)
  if (items.some((item) => !item)) throw new LayoutError('That item does not exist')
  const free = items.find((item) => item.free)
  if (free) throw new LayoutError(`The ${free.name} is free: everyone has one`)

  const owned = new Set(await readOwnedWear(db, owner))
  const already = items.find((item) => owned.has(item.id))
  if (already) throw new LayoutError(owner === buyer ? `You already own the ${already.name}` : `They already own the ${already.name}`, 409)

  return { priceUsd: items.reduce((total, item) => total + item.priceUsd, 0), items: items.map((item) => item.id) }
}

/**
 * Grants a paid 'wear' order's items to its buyer, or to the one it's a gift for, inside the
 * confirm's transaction. Anything they came to own meanwhile is left as it was.
 */
export async function grantWear(connection, order, paidAt) {
  const gift = isEvmAddress(order.gift_to || '')
  for (const id of String(order.items).split(',').filter((entry) => findWear(entry))) {
    if (gift) {
      await connection.execute('INSERT IGNORE INTO island_wardrobe (wallet_address, item_id, order_id, gifted_by, acquired_at) VALUES (?, ?, ?, ?, ?)', [order.gift_to, id, order.id, order.buyer_address, paidAt])
    } else {
      await connection.execute('INSERT IGNORE INTO island_wardrobe (wallet_address, item_id, order_id, acquired_at) VALUES (?, ?, ?, ?)', [order.buyer_address, id, order.id, paidAt])
    }
  }
}

/** Tells someone what they were given, and by whom. Best effort: the gift is already theirs. */
export async function notifyGift(db, order) {
  if (!isEvmAddress(order.gift_to || '')) return
  const names = String(order.items).split(',').map(findWear).filter(Boolean).map((item) => item.name)
  if (!names.length) return
  const what = names.length === 1 ? `the ${names[0]}` : `${names.length} Closet items`
  const from = order.buyer_address
  const short = `${from.slice(0, 6)}...${from.slice(-4)}`
  const note = order.gift_note ? ` "${order.gift_note}"` : ''
  try {
    await db.execute(
      `INSERT INTO notifications (recipient_wallet_address, actor_wallet_address, action_type, entity_type, entity_id, network_id, tx_hash, title, message, action_url, data, push_status, email_status)
       VALUES (?, ?, 'island_gift_received', 'user', ?, ?, ?, 'Gift on Hup Island', ?, '/islands', ?, 'pending', 'skipped')`,
      [order.gift_to, from, from, Number(order.network_id), order.tx_hash ?? null, `${short} gave you ${what} on Hup Island.${note}`, JSON.stringify({ from, items: names, note: order.gift_note ?? null, offchain: true })],
    )
  } catch (error) {
    console.warn('[ISLAND_GIFT_NOTIFY]:', error.message)
  }
}
