/**
 * @file lib/islandShop.js
 * @description Hup Island, offchain for now. Server-only.
 *
 * Mini islands are sold the way avatar decorations are (lib/decorationShop.js): a quote fixes one
 * coin amount at the USD price of the moment, the buyer sends it to the treasury in one plain
 * transfer (from a wallet or a Universal Profile), and confirming the order checks that transfer
 * onchain (lib/onchainPayment.js) and grants the islands. While a quote is open its islands are held
 * for it, so two buyers can't pay for the same one; the hold never stands in its own buyer's way (a
 * retry gets their open quote back), and a buyer who declines in their wallet lets it go at once
 * (releaseIslandOrder). Confirming is safe to repeat.
 *
 * Layouts are saved by the island owner's signature over lib/islandLayout's message, using the
 * free starter kit. Plot numbers are config/islandPlots.js's, so they can become NFTs on the same ids.
 */

import { randomBytes } from 'node:crypto'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { SHOVELS, SHOVEL_PACKS, findShovel, findTreasure } from '@/config/islandDig'
import { BAIT_PACKS } from '@/config/islandFish'
import { MAX_PLOTS_PER_ORDER, PLOTS, findPlot, plotPrice } from '@/config/islandPlots'
import { islandLevel, nextIslandLevel } from '@/config/islandLevels'
import { addSaleToJackpot, creditShovelLevel, creditShovels, diamondCount, shovelLevel, treasureCounts } from '@/lib/islandDig'
import { creditBait } from '@/lib/islandFish'
import { LAYOUT_SIGNATURE_TTL, LayoutError, islandLayoutMessage, normalizeLayout, normalizePlotName, normalizeSound } from '@/lib/islandLayout'
import { assertShowcaseHeld, markShowcaseHeld } from '@/lib/islandShowcase'
import { blockTime, claimTreasuryReceipt, coinPrice, isTxHash, paymentChain, readPayment } from '@/lib/onchainPayment'
import { FIRST_SELLER } from '@/lib/islandMarket'
import { grantAd, quoteAd } from '@/lib/islandAds'
import { readActiveTheme } from '@/lib/islandThemes'
import { giftOf, grantWear, notifyGift, quoteWear } from '@/lib/islandWardrobe'
import { DRINK_MINUTES, findDrink } from '@/config/islandClubBar'
import { grantPet, grantPetFood, notifyPetGift, petTablesMissing, quotePet, quotePetFood } from '@/lib/islandPets'
import { grantTv, quoteTv, readTvScreens, tvTablesMissing } from '@/lib/islandTv'

const QUOTE_TTL_SECONDS = 15 * 60
// A retry gets the buyer's own open quote back while it has at least this long to run
const QUOTE_REUSE_SECONDS = 5 * 60
const CLOCK_SKEW_SECONDS = 60
const MICRO_COIN = 10n ** 12n
const ORDER_ID_RE = /^[a-f0-9]{32}$/

export { LayoutError as IslandError }

const now = () => Math.floor(Date.now() / 1000)

/** A database without the island tables reads as "not set up yet", with the migration named. */
export const islandTablesMissing = (error) => {
  if (error?.code !== 'ER_NO_SUCH_TABLE') return null
  console.warn('[ISLAND_TABLES_MISSING]: apply deploy/migrations/20261201-island-plots.sql')
  return new LayoutError('Hup Island is not set up on this deployment yet', 503)
}

/** The island treasury from the deployment's env, or null when it has none. */
export const islandTreasury = () => {
  const address = normalizeAddress(process.env.ISLAND_TREASURY_ADDRESS || process.env.DECORATIONS_TREASURY_ADDRESS || '')
  return isEvmAddress(address) ? address : null
}

const treasury = () => {
  const address = islandTreasury()
  if (!address) throw new LayoutError('Hup Island sales are not set up on this deployment', 503)
  return address
}

// --- Reads ---

/**
 * Owners, names and layouts of every sold plot, the price of those listed on the island market
 * (`forSale`, LYX in wei) and the season or holiday running now (`theme`, lib/islandThemes.js, or
 * null): what the island shows everyone. Each NFT frame says whether its island's owner still holds
 * its NFT (`nft.held`, lib/islandShowcase.js). An island with a TV says what's on it (`tv`,
 * lib/islandTv.js's readTvScreens; null without one).
 */
export async function readIslandWorld(db) {
  const [[plots], [layouts], [listings], theme, screens] = await Promise.all([
    db.execute('SELECT plot_id, owner_address, name, level FROM island_plots').catch((error) => {
      // Before the levels' migration every island is level 1
      if (error?.code !== 'ER_BAD_FIELD_ERROR') throw error
      return db.execute('SELECT plot_id, owner_address, name, 1 AS level FROM island_plots')
    }),
    db.execute('SELECT plot_id, objects, sound_url FROM island_layouts'),
    // Before the market's migration there's nothing listed, not a broken island
    db.execute('SELECT plot_id, seller_address, price_wei FROM island_listings').catch((error) => {
      if (error?.code === 'ER_NO_SUCH_TABLE') return [[]]
      throw error
    }),
    readActiveTheme(db),
    readTvScreens(db),
  ])
  const layoutOf = new Map(layouts.map((row) => [row.plot_id, row]))
  const listingOf = new Map(listings.map((row) => [row.plot_id, row]))
  const world = plots.map((row) => ({
    id: row.plot_id,
    owner: row.owner_address,
    name: row.name,
    level: islandLevel(row.level).level,
    objects: layoutOf.has(row.plot_id) ? JSON.parse(layoutOf.get(row.plot_id).objects) : [],
    sound: layoutOf.get(row.plot_id)?.sound_url || null,
    forSale: listingOf.get(row.plot_id)?.seller_address === row.owner_address ? listingOf.get(row.plot_id).price_wei : null,
    tv: screens.get(Number(row.plot_id)) ?? null,
  }))
  await markShowcaseHeld(world)
  return { theme, plots: world }
}

/** Island levels before deploy/migrations/20261217-island-levels.sql: a clear 503 instead of a crash. */
const levelsMissing = (error) => {
  if (error?.code !== 'ER_BAD_FIELD_ERROR' && !/Data truncated for column 'kind'/.test(error?.message ?? '')) return null
  console.warn('[ISLAND_LEVELS_MISSING]: apply deploy/migrations/20261217-island-levels.sql')
  return new LayoutError('Island upgrades are not set up on this deployment yet', 503)
}

/** A wallet's islands. */
export async function readInventory(db, address) {
  const owner = normalizeAddress(address)
  if (!isEvmAddress(owner)) return { plots: [] }
  const [plots] = await db.execute('SELECT plot_id, name FROM island_plots WHERE owner_address = ? ORDER BY plot_id', [owner])
  return { plots: plots.map((row) => ({ id: row.plot_id, name: row.name })) }
}

/**
 * Every island owner for the admin, most islands first: each one's islands (number, sign, tier,
 * how many things stand on it, when it was bought), with how many islands are sold of all there are.
 */
export async function listIslandOwners(db) {
  const [rows] = await db.execute(
    `SELECT p.plot_id, p.owner_address, p.name, p.acquired_at, l.objects, l.signed_at
     FROM island_plots p LEFT JOIN island_layouts l ON l.plot_id = p.plot_id
     ORDER BY p.acquired_at, p.plot_id`,
  )
  const owners = new Map()
  for (const row of rows) {
    const plot = findPlot(row.plot_id)
    const owner = owners.get(row.owner_address) ?? { wallet: row.owner_address, plots: [], firstAt: null, lastAt: null, valueUsd: 0 }
    const acquiredAt = Number(row.acquired_at) * 1000
    owner.plots.push({
      id: Number(row.plot_id),
      name: row.name,
      tier: plot?.tier ?? null,
      objects: row.objects ? JSON.parse(row.objects).length : 0,
      decoratedAt: row.signed_at ? Number(row.signed_at) * 1000 : null,
      acquiredAt,
    })
    owner.firstAt ??= acquiredAt
    owner.lastAt = acquiredAt
    owner.valueUsd += plot ? plotPrice(plot) : 0
    owners.set(row.owner_address, owner)
  }
  return {
    sold: rows.length,
    total: PLOTS.length,
    owners: [...owners.values()].sort((a, b) => b.plots.length - a.plots.length || a.firstAt - b.firstAt),
  }
}

// --- Orders ---

/**
 * Islands held for other buyers by quotes still open (unpaid, unexpired). A buyer's own open quotes
 * don't count: someone who declined in their wallet and tries again was being told their own hold
 * was "someone else" buying the island.
 */
async function heldByOpenQuotes(db, buyer) {
  const [rows] = await db.execute("SELECT items FROM island_orders WHERE kind = 'plot' AND tx_hash IS NULL AND expires_at > ? AND buyer_address <> ?", [now(), buyer])
  return new Set(rows.flatMap((row) => String(row.items).split(',').filter(Boolean).map(Number)))
}

/** The same order again for a buyer who already has it open: the same islands, on the same network, with time to run. */
async function openQuoteFor(db, buyer, ids, networkId) {
  const wanted = [...ids].sort((a, b) => a - b).join(',')
  const [rows] = await db.execute(
    "SELECT id, items, amount_wei, price_usd, expires_at FROM island_orders WHERE kind = 'plot' AND buyer_address = ? AND network_id = ? AND tx_hash IS NULL AND expires_at > ? ORDER BY created_at DESC",
    [buyer, networkId, now() + QUOTE_REUSE_SECONDS],
  )
  const same = rows.find((row) => String(row.items).split(',').filter(Boolean).map(Number).sort((a, b) => a - b).join(',') === wanted)
  return same ? { orderId: same.id, amountWei: String(same.amount_wei), priceUsd: Number(same.price_usd), expiresAt: Number(same.expires_at) } : null
}

/**
 * Prices islands, a dig pack, a bait pack, a shovel upgrade, an island level or TV, a billboard ad,
 * wardrobe items, a pet or food for one for a buyer and opens one order for them.
 * @param {Object} body `{ buyer, kind: 'plot'|'shovels'|'bait'|'upgrade'|'level'|'tv'|'ad'|'wear'|'drink'|'pet'|'petfood', items, chainId, giftTo?, giftNote?, name? }`:
 *   island numbers, one dig pack id (config/islandDig's SHOVEL_PACKS), one bait pack id
 *   (config/islandFish's BAIT_PACKS), one shovel id ('iron',
 *   'golden', 'diamond'), one saved ad draft's id (lib/islandAds.js), wardrobe item ids (config/islandWardrobe.js) or
 *   one drink from the Hup Club's bar (config/islandClubBar.js), a pet (`[breed, sex]`, with `name`
 *   what it'll be called) or food for one (`[pet id, pack id]`, config/islandPets.js).
 *   Wardrobe items and pets can be a gift: `giftTo` is the wallet they're for, `giftNote` a line for them.
 */
export async function quoteIslandOrder(db, body) {
  const buyer = normalizeAddress(body?.buyer)
  if (!isEvmAddress(buyer)) throw new LayoutError('A valid wallet address is required')
  const kind = ['plot', 'shovels', 'bait', 'upgrade', 'level', 'tv', 'ad', 'wear', 'drink', 'pet', 'petfood'].includes(body?.kind) ? body.kind : null
  if (!kind) throw new LayoutError('Choose something to buy')
  const to = treasury()
  let priceUsd
  let items
  // A pet order's name for its pet
  let label = null
  // A fixed price in the network's coin (the seal's LYX), in place of a dollar price
  let priceCoin = null
  const gift = kind === 'wear' || kind === 'pet' ? giftOf(buyer, body) : null
  if (kind === 'pet') {
    ;({ priceUsd, items, label, priceLyx: priceCoin } = await quotePet(db, buyer, body?.items, body?.name, paymentChain(body?.chainId)).catch((error) => {
      throw petTablesMissing(error) ?? error
    }))
  } else if (kind === 'petfood') {
    ;({ priceUsd, items } = await quotePetFood(db, body?.items).catch((error) => {
      throw petTablesMissing(error) ?? error
    }))
  } else if (kind === 'ad') {
    ;({ priceUsd, items } = await quoteAd(db, buyer, body?.items))
  } else if (kind === 'wear') {
    ;({ priceUsd, items } = await quoteWear(db, buyer, body?.items, gift?.to))
  } else if (kind === 'upgrade') {
    const shovel = findShovel(Array.isArray(body?.items) ? body.items[0] : null)
    if (!shovel?.priceUsd) throw new LayoutError('Choose a shovel to buy')
    if ((await shovelLevel(db, buyer)) >= shovel.level) throw new LayoutError('Your shovel is already as good as that')
    if (shovel.supply) {
      // Other buyers' open quotes are held against the supply; the buyer's own aren't counted twice
      const [[open]] = await db.execute("SELECT COUNT(*) AS n FROM island_orders WHERE kind = 'upgrade' AND items = ? AND tx_hash IS NULL AND expires_at > ? AND buyer_address <> ?", [shovel.id, now(), buyer])
      if ((await diamondCount(db)) + Number(open.n) >= shovel.supply) throw new LayoutError(`All ${shovel.supply} ${shovel.name}s are taken`, 409)
    }
    priceUsd = shovel.priceUsd
    items = [shovel.id]
  } else if (kind === 'level') {
    // The next level for an island the buyer owns: items are [island, level]
    const plot = findPlot(Array.isArray(body?.items) ? body.items[0] : null)
    if (!plot) throw new LayoutError('Choose one of your islands to upgrade')
    const [[held]] = await db.execute('SELECT owner_address, level FROM island_plots WHERE plot_id = ?', [plot.id]).catch((error) => {
      throw levelsMissing(error) ?? error
    })
    if (!held || held.owner_address !== buyer) throw new LayoutError('Only the island’s owner can upgrade it', 403)
    const next = nextIslandLevel(held.level)
    if (!next) throw new LayoutError('This island is already at the top level', 409)
    priceUsd = next.priceUsd
    items = [String(plot.id), String(next.level)]
  } else if (kind === 'tv') {
    // A TV for an island the buyer owns: items are [island]
    ;({ priceUsd, items } = await quoteTv(db, buyer, body?.items))
  } else if (kind === 'drink') {
    const drink = findDrink(Array.isArray(body?.items) ? body.items[0] : null)
    if (!drink) throw new LayoutError('Choose something from the bar')
    priceUsd = drink.priceUsd
    items = [drink.id]
  } else if (kind === 'shovels') {
    const pack = SHOVEL_PACKS[Array.isArray(body?.items) ? body.items[0] : null]
    if (!pack) throw new LayoutError('Choose a shovel pack')
    priceUsd = pack.priceUsd
    items = [pack.id]
  } else if (kind === 'bait') {
    const pack = BAIT_PACKS[Array.isArray(body?.items) ? body.items[0] : null]
    if (!pack) throw new LayoutError('Choose a bait pack')
    priceUsd = pack.priceUsd
    items = [pack.id]
  } else {
    const ids = [...new Set((Array.isArray(body?.items) ? body.items : []).map(Number))]
    if (!ids.length) throw new LayoutError('Choose an island to buy')
    if (ids.length > MAX_PLOTS_PER_ORDER) throw new LayoutError(`Up to ${MAX_PLOTS_PER_ORDER} islands at a time`)
    const plots = ids.map(findPlot)
    if (plots.some((plot) => !plot)) throw new LayoutError('That island does not exist')
    const [taken] = await db.query('SELECT plot_id FROM island_plots WHERE plot_id IN (?)', [ids])
    if (taken.length) throw new LayoutError(`Island #${taken[0].plot_id} is already taken`, 409)
    const held = await heldByOpenQuotes(db, buyer)
    const reserved = ids.find((id) => held.has(id))
    if (reserved) throw new LayoutError(`Island #${reserved} is being bought by someone right now, try another`, 409)
    const chain = paymentChain(body?.chainId)
    const again = await openQuoteFor(db, buyer, ids, chain.id)
    if (again) return { ...again, to, chainId: chain.id, symbol: chain.nativeCurrency.symbol }
    priceUsd = plots.reduce((total, plot) => total + plotPrice(plot), 0)
    items = ids.map(String)
  }

  const chain = paymentChain(body?.chainId)
  const usdPrice = await coinPrice(chain)
  if (priceCoin) priceUsd = Math.round(priceCoin * usdPrice * 100) / 100
  const amountWei = priceCoin ? BigInt(priceCoin) * 10n ** 18n : BigInt(Math.ceil((priceUsd / usdPrice) * 1e6)) * MICRO_COIN
  const id = randomBytes(16).toString('hex')
  const createdAt = now()
  const expiresAt = createdAt + QUOTE_TTL_SECONDS
  if (kind === 'pet') {
    // A pet: the name it'll carry, and who it's for when it's a gift (deploy/migrations/20261216-island-pets.sql)
    await db
      .execute(
        `INSERT INTO island_orders (id, kind, buyer_address, items, gift_to, gift_note, label, network_id, pay_to, amount_wei, price_usd, coin_usd_price, created_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, kind, buyer, items.join(','), gift?.to ?? null, gift?.note ?? null, label, chain.id, to, amountWei.toString(), priceUsd, usdPrice, createdAt, expiresAt],
      )
      .catch((error) => {
        throw petTablesMissing(error) ?? error
      })
  } else if (gift) {
    // A gift names who it's for (deploy/migrations/20261214-island-gifts.sql)
    await db
      .execute(
        `INSERT INTO island_orders (id, kind, buyer_address, items, gift_to, gift_note, network_id, pay_to, amount_wei, price_usd, coin_usd_price, created_at, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, kind, buyer, items.join(','), gift.to, gift.note, chain.id, to, amountWei.toString(), priceUsd, usdPrice, createdAt, expiresAt],
      )
      .catch((error) => {
        if (error?.code !== 'ER_BAD_FIELD_ERROR') throw error
        console.warn('[ISLAND_GIFTS_MISSING]: apply deploy/migrations/20261214-island-gifts.sql')
        throw new LayoutError('Gifts are not set up on this deployment yet', 503)
      })
  } else {
    await db.execute(
      `INSERT INTO island_orders (id, kind, buyer_address, items, network_id, pay_to, amount_wei, price_usd, coin_usd_price, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, kind, buyer, items.join(','), chain.id, to, amountWei.toString(), priceUsd, usdPrice, createdAt, expiresAt],
    ).catch((error) => {
      throw (kind === 'level' && levelsMissing(error)) || (kind === 'tv' && tvTablesMissing(error)) || error
    })
  }
  return { orderId: id, to, chainId: chain.id, amountWei: amountWei.toString(), symbol: chain.nativeCurrency.symbol, priceUsd, expiresAt }
}

/**
 * Lets go of an unpaid order its buyer won't pay after all (they declined in their wallet, or the
 * transfer never went out), so whatever it held is free for anyone at once instead of in 15
 * minutes. Asked with the order's id, which only its buyer was given, and their address; a paid
 * order is left alone. Confirming doesn't check expiry, so a payment that did go out still lands.
 */
export async function releaseIslandOrder(db, body) {
  const buyer = normalizeAddress(body?.buyer)
  if (!ORDER_ID_RE.test(String(body?.orderId)) || !isEvmAddress(buyer)) throw new LayoutError('An order and its buyer are required')
  const at = now()
  const [released] = await db.execute('UPDATE island_orders SET expires_at = ? WHERE id = ? AND buyer_address = ? AND tx_hash IS NULL AND expires_at > ?', [at - 1, body.orderId, buyer, at])
  return { released: released.affectedRows > 0 }
}

/**
 * Checks the transfer that pays an order and grants it. The quote's expiry isn't enforced here: by
 * now the money has moved, and honouring a real payment beats refusing it over minutes of drift.
 */
export async function confirmIslandOrder(db, body) {
  if (!ORDER_ID_RE.test(String(body?.orderId)) || !isTxHash(body?.txHash)) throw new LayoutError('An order and its transaction are required')
  const txHash = body.txHash.toLowerCase()
  const [[order]] = await db.execute('SELECT * FROM island_orders WHERE id = ?', [body.orderId])
  if (!order) throw new LayoutError('That order does not exist', 404)
  const items = String(order.items).split(',').filter(Boolean)
  const done = async () => ({ kind: order.kind, items, inventory: await readInventory(db, order.buyer_address) })

  if (order.tx_hash) {
    if (order.tx_hash === txHash) return done()
    throw new LayoutError('That order is already paid by another transfer', 409)
  }

  // The address the order was quoted to pay (older orders: the treasury)
  const to = isEvmAddress(order.pay_to || '') ? order.pay_to : treasury()
  const chain = paymentChain(order.network_id)
  const { paid, blockNumber, provider } = await readPayment(chain, txHash, order.buyer_address, to)
  if (paid <= 0n) throw new LayoutError('That transfer is not a payment from this wallet to Hup')
  if (paid < BigInt(order.amount_wei)) throw new LayoutError('That transfer is less than the quoted price')
  if ((await blockTime(provider, blockNumber)) < Number(order.created_at) - CLOCK_SKEW_SECONDS) throw new LayoutError('That transfer was sent before this order was opened')

  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const paidAt = now()
    await claimTreasuryReceipt(connection, chain.id, txHash, to, 'island')
    const [marked] = await connection.execute('UPDATE island_orders SET tx_hash = ?, paid_at = ? WHERE id = ? AND tx_hash IS NULL', [txHash, paidAt, order.id])
    if (!marked.affectedRows) {
      await connection.rollback()
      const [[current]] = await db.execute('SELECT tx_hash FROM island_orders WHERE id = ?', [order.id])
      if (current?.tx_hash === txHash) return done()
      throw new LayoutError('That order is already paid by another transfer', 409)
    }
    if (order.kind === 'wear') {
      // Wardrobe items: the buyer's to wear from now on
      await grantWear(connection, order, paidAt)
    } else if (order.kind === 'pet') {
      // A pet: its buyer's (or the one it's a gift for) from now on
      await grantPet(connection, order, paidAt)
    } else if (order.kind === 'petfood') {
      // Food for a pet: its price fills that pet's bowl
      await grantPetFood(connection, order)
    } else if (order.kind === 'ad') {
      // A billboard ad: its weeks are booked and it waits for the admin's review
      await grantAd(connection, order)
    } else if (order.kind === 'shovels') {
      const pack = SHOVEL_PACKS[items[0]]
      if (!pack) throw new LayoutError('That dig pack no longer exists. Contact Hup support for a refund.', 409)
      await creditShovels(connection, order.buyer_address, pack.digs)
    } else if (order.kind === 'bait') {
      const pack = BAIT_PACKS[items[0]]
      if (!pack) throw new LayoutError('That bait pack no longer exists. Contact Hup support for a refund.', 409)
      await creditBait(connection, order.buyer_address, pack.casts)
    } else if (order.kind === 'upgrade') {
      const shovel = findShovel(items[0]) ?? SHOVELS[0]
      await creditShovelLevel(connection, order.buyer_address, shovel.level)
    } else if (order.kind === 'level') {
      // An island's next level: the island's from now on, whoever holds it (it never goes down)
      await connection.execute('UPDATE island_plots SET level = GREATEST(level, ?) WHERE plot_id = ?', [islandLevel(items[1]).level, Number(items[0])])
    } else if (order.kind === 'tv') {
      // A TV: the island's from now on, whoever holds it
      await grantTv(connection, order, paidAt)
    } else if (order.kind === 'drink') {
      // A drink from the club's bar: its dance is theirs from now
      const drink = findDrink(items[0])
      if (!drink) throw new LayoutError('That drink is no longer on the menu. Contact Hup support for a refund.', 409)
      // Each drink runs its own time; the same one bought again while it runs adds to it
      const [[running]] = await connection.execute('SELECT MAX(ends_at) AS ends_at FROM island_club_drinks WHERE wallet_address = ? AND item_id = ? AND ends_at > ?', [order.buyer_address, drink.id, paidAt])
      const from = Math.max(paidAt, Number(running?.ends_at) || 0)
      await connection.execute('INSERT INTO island_club_drinks (order_id, wallet_address, item_id, starts_at, ends_at) VALUES (?, ?, ?, ?, ?)', [order.id, order.buyer_address, drink.id, paidAt, from + DRINK_MINUTES * 60])
    } else if (order.kind === 'treats') {
      // A treat pack for Coco the island dog, quoted before she left: paid, with nothing left to grant
    } else {
      // The order's coins in cents of its USD price, to split between its islands for their history
      const orderCents = BigInt(Math.round(Number(order.price_usd) * 100))
      for (const plotId of items) {
        // The quote held the island, so a clash here means a hold expired and someone else paid first
        await connection.execute('INSERT INTO island_plots (plot_id, owner_address, order_id, acquired_at) VALUES (?, ?, ?, ?)', [Number(plotId), order.buyer_address, order.id, paidAt])
        // Its first sale, from Hup, at the shop's price: the start of its real estate history
        const priceUsd = plotPrice(findPlot(plotId))
        const share = orderCents > 0n ? (BigInt(order.amount_wei) * BigInt(Math.round(priceUsd * 100))) / orderCents : 0n
        await connection.execute(
          "INSERT INTO island_plot_history (plot_id, from_address, to_address, kind, price_wei, price_usd, network_id, tx_hash, created_at) VALUES (?, ?, ?, 'first', ?, ?, ?, ?, ?)",
          [Number(plotId), FIRST_SELLER, order.buyer_address, share.toString(), priceUsd, Number(order.network_id), txHash, paidAt],
        )
      }
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    if (error?.code === 'ER_DUP_ENTRY') {
      throw new LayoutError('Someone else bought that island first. Contact Hup support for a refund.', 409)
    }
    throw error
  } finally {
    connection.release()
  }
  // Dig packs, bait packs, shovels and island levels feed the running season's prize
  if (['shovels', 'bait', 'upgrade', 'level'].includes(order.kind)) await addSaleToJackpot(db, Number(order.price_usd))
  // A gift: its new owner hears who it's from
  if (order.kind === 'wear') await notifyGift(db, { ...order, tx_hash: txHash })
  if (order.kind === 'pet') await notifyPetGift(db, { ...order, tx_hash: txHash })
  return done()
}

// --- Layouts ---

/**
 * Saves a plot's layout and name from its owner's signature.
 * @param {Object} body `{ address, plot, objects, name, signedAt, signature, chainId }`.
 * @param {Function} verifySignature lib/walletSignature's verifyWalletSignature.
 */
export async function saveIslandLayout(db, body, verifySignature) {
  const address = normalizeAddress(body?.address)
  if (!isEvmAddress(address)) throw new LayoutError('A valid wallet address is required')
  const plot = findPlot(body?.plot)
  if (!plot) throw new LayoutError('That island does not exist')
  const signedAt = Number(body?.signedAt)
  if (!Number.isInteger(signedAt) || Math.abs(now() - signedAt) > LAYOUT_SIGNATURE_TTL) throw new LayoutError('That signature is too old, sign again')
  if (typeof body?.signature !== 'string' || !body.signature || body.signature.length > 16384) throw new LayoutError('A wallet signature is required')

  // The island's level sets how much it holds, so its owner is read first
  const [[holder]] = await db.execute('SELECT owner_address, level FROM island_plots WHERE plot_id = ?', [plot.id])
  if (!holder || holder.owner_address !== address) throw new LayoutError('Only the island’s owner can decorate it', 403)
  const objects = normalizeLayout(body.objects, { level: holder.level })
  const name = normalizePlotName(body.name)
  const sound = normalizeSound(body.sound)
  const message = islandLayoutMessage({ address, plot: plot.id, objects, name, sound, signedAt })
  if (!(await verifySignature(address, message, body.signature, { chainId: body.chainId }))) throw new LayoutError('That signature does not match this wallet', 401)

  // Legendary finds: no more placed, across all the owner's islands, than they've dug up
  const treasures = objects.filter((object) => findTreasure(object.item))
  if (treasures.length) {
    const held = await treasureCounts(db, address)
    const [others] = await db.execute(
      'SELECT l.objects FROM island_layouts l JOIN island_plots p ON p.plot_id = l.plot_id WHERE p.owner_address = ? AND l.plot_id <> ?',
      [address, plot.id],
    )
    const placed = new Map()
    for (const object of [...treasures, ...others.flatMap((row) => JSON.parse(row.objects))]) {
      if (findTreasure(object.item)) placed.set(object.item, (placed.get(object.item) || 0) + 1)
    }
    for (const [item, count] of placed) {
      const have = held.get(item) || 0
      if (count > have) throw new LayoutError(have ? `You have found ${have} ${findTreasure(item).name}, not ${count}` : `Dig up a ${findTreasure(item).name} first`, 403)
    }
  }

  // A signature older than the saved layout's would replay a layout the owner already replaced
  const [[current]] = await db.execute('SELECT signed_at FROM island_layouts WHERE plot_id = ?', [plot.id])
  if (current && Number(current.signed_at) >= signedAt) throw new LayoutError('A newer layout is already saved for this island', 409)
  // NFT frames: the owner holds each NFT shown, read onchain now (the last check: it's the slow one)
  await assertShowcaseHeld(objects, address)
  await db.execute(
    `INSERT INTO island_layouts (plot_id, objects, signed_at, updated_by, sound_url) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE objects = VALUES(objects), signed_at = VALUES(signed_at), updated_by = VALUES(updated_by)${sound === undefined ? '' : ', sound_url = VALUES(sound_url)'}`,
    [plot.id, JSON.stringify(objects), signedAt, address, sound || null],
  )
  await db.execute('UPDATE island_plots SET name = ? WHERE plot_id = ?', [name, plot.id])
  return { plot: plot.id, objects, name, sound: sound ?? null }
}
