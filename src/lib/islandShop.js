/**
 * @file lib/islandShop.js
 * @description Hup Island, offchain for now. Server-only.
 *
 * Mini islands are sold the way avatar decorations are (lib/decorationShop.js): a quote fixes one
 * coin amount at the USD price of the moment, the buyer sends it to the treasury in one plain
 * transfer (from a wallet or a Universal Profile), and confirming the order checks that transfer
 * onchain (lib/onchainPayment.js) and grants the islands. While a quote is open its islands are held
 * for it, so two buyers can't pay for the same one. Confirming is safe to repeat.
 *
 * Layouts are saved by the island owner's signature over lib/islandLayout's message, using the
 * free starter kit. Plot numbers are config/islandPlots.js's, so they can become NFTs on the same ids.
 */

import { randomBytes } from 'node:crypto'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { SHOVELS, SHOVEL_PACKS, findShovel, findTreasure } from '@/config/islandDig'
import { MAX_PLOTS_PER_ORDER, findPlot, plotPrice } from '@/config/islandPlots'
import { addSaleToJackpot, creditShovelLevel, creditShovels, diamondCount, shovelLevel, treasureCounts } from '@/lib/islandDig'
import { LAYOUT_SIGNATURE_TTL, LayoutError, islandLayoutMessage, normalizeLayout, normalizePlotName, normalizeSound } from '@/lib/islandLayout'
import { blockTime, coinPrice, isTxHash, paymentChain, readPayment } from '@/lib/onchainPayment'

const QUOTE_TTL_SECONDS = 15 * 60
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

const treasury = () => {
  const address = normalizeAddress(process.env.ISLAND_TREASURY_ADDRESS || process.env.DECORATIONS_TREASURY_ADDRESS || '')
  if (!isEvmAddress(address)) throw new LayoutError('Hup Island sales are not set up on this deployment', 503)
  return address
}

// --- Reads ---

/** Owners, names and layouts of every sold plot: what the island shows everyone. */
export async function readIslandWorld(db) {
  const [[plots], [layouts]] = await Promise.all([
    db.execute('SELECT plot_id, owner_address, name FROM island_plots'),
    db.execute('SELECT plot_id, objects, sound_url FROM island_layouts'),
  ])
  const layoutOf = new Map(layouts.map((row) => [row.plot_id, row]))
  return {
    plots: plots.map((row) => ({
      id: row.plot_id,
      owner: row.owner_address,
      name: row.name,
      objects: layoutOf.has(row.plot_id) ? JSON.parse(layoutOf.get(row.plot_id).objects) : [],
      sound: layoutOf.get(row.plot_id)?.sound_url || null,
    })),
  }
}

/** A wallet's islands. */
export async function readInventory(db, address) {
  const owner = normalizeAddress(address)
  if (!isEvmAddress(owner)) return { plots: [] }
  const [plots] = await db.execute('SELECT plot_id, name FROM island_plots WHERE owner_address = ? ORDER BY plot_id', [owner])
  return { plots: plots.map((row) => ({ id: row.plot_id, name: row.name })) }
}

// --- Orders ---

/** Islands held by quotes still open (unpaid, unexpired). */
async function heldByOpenQuotes(db) {
  const [rows] = await db.execute("SELECT items FROM island_orders WHERE kind = 'plot' AND tx_hash IS NULL AND expires_at > ?", [now()])
  return new Set(rows.flatMap((row) => String(row.items).split(',').filter(Boolean).map(Number)))
}

/**
 * Prices islands, a dig pack or a shovel upgrade for a buyer and opens one order for them.
 * @param {Object} body `{ buyer, kind: 'plot'|'shovels'|'upgrade', items, chainId }`: island numbers,
 *   one dig pack id (config/islandDig's SHOVEL_PACKS) or one shovel id ('iron', 'golden', 'diamond').
 */
export async function quoteIslandOrder(db, body) {
  const to = treasury()
  const buyer = normalizeAddress(body?.buyer)
  if (!isEvmAddress(buyer)) throw new LayoutError('A valid wallet address is required')
  const kind = ['plot', 'shovels', 'upgrade'].includes(body?.kind) ? body.kind : null
  if (!kind) throw new LayoutError('Choose something to buy')
  let priceUsd
  let items
  if (kind === 'upgrade') {
    const shovel = findShovel(Array.isArray(body?.items) ? body.items[0] : null)
    if (!shovel?.priceUsd) throw new LayoutError('Choose a shovel to buy')
    if ((await shovelLevel(db, buyer)) >= shovel.level) throw new LayoutError('Your shovel is already as good as that')
    if (shovel.supply) {
      const [[open]] = await db.execute("SELECT COUNT(*) AS n FROM island_orders WHERE kind = 'upgrade' AND items = ? AND tx_hash IS NULL AND expires_at > ?", [shovel.id, now()])
      if ((await diamondCount(db)) + Number(open.n) >= shovel.supply) throw new LayoutError(`All ${shovel.supply} ${shovel.name}s are taken`, 409)
    }
    priceUsd = shovel.priceUsd
    items = [shovel.id]
  } else if (kind === 'shovels') {
    const pack = SHOVEL_PACKS[Array.isArray(body?.items) ? body.items[0] : null]
    if (!pack) throw new LayoutError('Choose a shovel pack')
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
    const held = await heldByOpenQuotes(db)
    const reserved = ids.find((id) => held.has(id))
    if (reserved) throw new LayoutError(`Island #${reserved} is being bought by someone right now, try another`, 409)
    priceUsd = plots.reduce((total, plot) => total + plotPrice(plot), 0)
    items = ids.map(String)
  }

  const chain = paymentChain(body?.chainId)
  const usdPrice = await coinPrice(chain)
  const amountWei = BigInt(Math.ceil((priceUsd / usdPrice) * 1e6)) * MICRO_COIN
  const id = randomBytes(16).toString('hex')
  const createdAt = now()
  const expiresAt = createdAt + QUOTE_TTL_SECONDS
  await db.execute(
    `INSERT INTO island_orders (id, kind, buyer_address, items, network_id, amount_wei, price_usd, coin_usd_price, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, kind, buyer, items.join(','), chain.id, amountWei.toString(), priceUsd, usdPrice, createdAt, expiresAt],
  )
  return { orderId: id, to, chainId: chain.id, amountWei: amountWei.toString(), symbol: chain.nativeCurrency.symbol, priceUsd, expiresAt }
}

/**
 * Checks the transfer that pays an order and grants it. The quote's expiry isn't enforced here: by
 * now the money has moved, and honouring a real payment beats refusing it over minutes of drift.
 */
export async function confirmIslandOrder(db, body) {
  const to = treasury()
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

  const chain = paymentChain(order.network_id)
  const { paid, blockNumber, provider } = await readPayment(chain, txHash, order.buyer_address, to)
  if (paid <= 0n) throw new LayoutError('That transfer is not a payment from this wallet to Hup')
  if (paid < BigInt(order.amount_wei)) throw new LayoutError('That transfer is less than the quoted price')
  if ((await blockTime(provider, blockNumber)) < Number(order.created_at) - CLOCK_SKEW_SECONDS) throw new LayoutError('That transfer was sent before this order was opened')

  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const paidAt = now()
    const [marked] = await connection.execute('UPDATE island_orders SET tx_hash = ?, paid_at = ? WHERE id = ? AND tx_hash IS NULL', [txHash, paidAt, order.id])
    if (!marked.affectedRows) {
      await connection.rollback()
      const [[current]] = await db.execute('SELECT tx_hash FROM island_orders WHERE id = ?', [order.id])
      if (current?.tx_hash === txHash) return done()
      throw new LayoutError('That order is already paid by another transfer', 409)
    }
    if (order.kind === 'shovels') {
      const pack = SHOVEL_PACKS[items[0]]
      if (!pack) throw new LayoutError('That dig pack no longer exists. Contact Hup support for a refund.', 409)
      await creditShovels(connection, order.buyer_address, pack.digs)
    } else if (order.kind === 'upgrade') {
      const shovel = findShovel(items[0]) ?? SHOVELS[0]
      await creditShovelLevel(connection, order.buyer_address, shovel.level)
    } else {
      for (const plotId of items) {
        // The quote held the island, so a clash here means a hold expired and someone else paid first
        await connection.execute('INSERT INTO island_plots (plot_id, owner_address, order_id, acquired_at) VALUES (?, ?, ?, ?)', [Number(plotId), order.buyer_address, order.id, paidAt])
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
  // Dig packs and shovels feed the running season's jackpot
  if (order.kind === 'shovels' || order.kind === 'upgrade') await addSaleToJackpot(db, Number(order.price_usd))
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

  const objects = normalizeLayout(body.objects)
  const name = normalizePlotName(body.name)
  const sound = normalizeSound(body.sound)
  const message = islandLayoutMessage({ address, plot: plot.id, objects, name, sound, signedAt })
  if (!(await verifySignature(address, message, body.signature, { chainId: body.chainId }))) throw new LayoutError('That signature does not match this wallet', 401)

  const [[holder]] = await db.execute('SELECT owner_address FROM island_plots WHERE plot_id = ?', [plot.id])
  if (!holder || holder.owner_address !== address) throw new LayoutError('Only the island’s owner can decorate it', 403)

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
  await db.execute(
    `INSERT INTO island_layouts (plot_id, objects, signed_at, updated_by, sound_url) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE objects = VALUES(objects), signed_at = VALUES(signed_at), updated_by = VALUES(updated_by)${sound === undefined ? '' : ', sound_url = VALUES(sound_url)'}`,
    [plot.id, JSON.stringify(objects), signedAt, address, sound || null],
  )
  await db.execute('UPDATE island_plots SET name = ? WHERE plot_id = ?', [name, plot.id])
  return { plot: plot.id, objects, name, sound: sound ?? null }
}
