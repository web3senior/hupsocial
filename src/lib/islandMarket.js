/**
 * @file lib/islandMarket.js
 * @description Hup Island real estate: players selling islands to each other. Server-only.
 *
 * Owners list islands at a fixed price in LYX and take offers on any island they own (listed or
 * not); each of those is signed by the wallet doing it, over lib/islandMarketMessage's text.
 * Owners can also transfer an island to another wallet for free, but only while the admin has
 * transfers on. While they're off, every change of hands is a sale through the contract, so Hup's
 * fee can't be skipped by settling the price elsewhere and transferring the island. Transfers are
 * kept as kind 'gift', as the history has always called them. Buying goes the way the island shop does, through a quote, a
 * payment and a confirm, but the payment goes through the HupIslandMarket contract on LUKSO, which
 * pays the seller and Hup's fee in one transaction and logs `Paid(orderId, buyer, seller, …)`.
 * Confirming reads that log and moves the island.
 *
 * A purchase holds its island while the buyer pays (15 minutes for a listing, a day for an
 * accepted offer): meanwhile the island can't be repriced, delisted, transferred or sold to anyone
 * else, so the seller can't take a payment and keep the island. Islands change hands furnished:
 * the layout, name and sound go with them. Legendary dig finds placed on the island stay with the
 * seller, since they count against what each owner has dug up.
 *
 * The contract's address and the transfers switch are the admin's settings (island_settings), not
 * env variables.
 */

import { randomBytes } from 'node:crypto'
import { ethers } from 'ethers'
import { isEvmAddress, normalizeAddress, sameAddress } from '@/lib/address'
import { PLOTS, PLOT_TIERS, findPlot } from '@/config/islandPlots'
import { findTreasure } from '@/config/islandDig'
import { LAYOUT_SIGNATURE_TTL, LayoutError } from '@/lib/islandLayout'
import { MARKET_ACTIONS, islandMarketMessage } from '@/lib/islandMarketMessage'
import { blockTime, coinPrice, isTxHash, paymentChain } from '@/lib/onchainPayment'
import { getServerProvider } from '@/lib/serverRpc'

// LUKSO mainnet: prices are in LYX, so a Universal Profile seller is always paid where it exists
export const MARKET_CHAIN_ID = 42
const LISTING_HOLD_SECONDS = 15 * 60
const OFFER_HOLD_SECONDS = 24 * 60 * 60
const CLOCK_SKEW_SECONDS = 60
const MIN_PRICE_WEI = 10n ** 16n // 0.01 LYX
const MAX_PRICE_WEI = 10n ** 27n // a billion LYX
const SALES_SHOWN = 20
// Most deals the history returns at once
const DEALS_SHOWN = 200
/** Who an island's first sale is from: Hup itself, written as the zero address. */
export const FIRST_SELLER = ethers.ZeroAddress
const TRADE_ID_RE = /^(0x)?[a-f0-9]{64}$/i
const FEE_CACHE_MS = 5 * 60_000

const PAID_TOPIC = ethers.id('Paid(bytes32,address,address,uint256,uint256)')
const MARKET_ABI = ['function feeBps() view returns (uint16)', 'function treasury() view returns (address)', 'function owner() view returns (address)', 'function version() view returns (string)']

const now = () => Math.floor(Date.now() / 1000)

/** A price in wei from what the page sent: a whole number within the market's range. */
const readPrice = (value) => {
  let price
  try {
    price = BigInt(String(value ?? ''))
  } catch {
    throw new LayoutError('Enter a price')
  }
  if (price < MIN_PRICE_WEI) throw new LayoutError('The lowest price is 0.01 LYX')
  if (price > MAX_PRICE_WEI) throw new LayoutError('That price is too high')
  return price
}

// --- Settings ---

/** The market contract the admin set, or null before one is. */
export async function readMarketAddress(db) {
  const [[row]] = await db.execute("SELECT value FROM island_settings WHERE name = 'market_address'")
  const address = normalizeAddress(row?.value || '')
  return isEvmAddress(address) ? address : null
}

/** Sets the market contract (an empty address turns buying off). */
export async function setMarketAddress(db, address) {
  const raw = String(address ?? '').trim()
  if (!raw) {
    await db.execute("DELETE FROM island_settings WHERE name = 'market_address'")
    return null
  }
  const market = normalizeAddress(raw)
  if (!isEvmAddress(market)) throw new LayoutError('Enter a valid contract address (0x…)')
  const provider = await getServerProvider(MARKET_CHAIN_ID)
  if (provider && (await provider.getCode(market)) === '0x') throw new LayoutError('There is no contract at that address on LUKSO')
  await db.execute("INSERT INTO island_settings (name, value, updated_at) VALUES ('market_address', ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)", [market, now()])
  return market
}

/** Whether owners may transfer islands to other wallets (the admin's switch; off until turned on). */
export async function readTransfersOpen(db) {
  const [[row]] = await db.execute("SELECT value FROM island_settings WHERE name = 'transfers'")
  return row?.value === '1'
}

/** Turns island transfers on or off. */
export async function setTransfersOpen(db, open) {
  await db.execute("INSERT INTO island_settings (name, value, updated_at) VALUES ('transfers', ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)", [open ? '1' : '0', now()])
  return Boolean(open)
}

let feeCache = null

/** The contract's fee, treasury and owner, read onchain (kept a few minutes); null when unreadable. */
export async function readMarketContract(address, { fresh = false } = {}) {
  if (!address) return null
  if (!fresh && feeCache?.address === address && Date.now() - feeCache.at < FEE_CACHE_MS) return feeCache.value
  try {
    const provider = await getServerProvider(MARKET_CHAIN_ID)
    if (!provider) return null
    const contract = new ethers.Contract(address, MARKET_ABI, provider)
    const [feeBps, treasury, owner, version] = await Promise.all([contract.feeBps(), contract.treasury(), contract.owner(), contract.version()])
    const value = { feeBps: Number(feeBps), treasury: normalizeAddress(treasury), owner: normalizeAddress(owner), version }
    feeCache = { address, at: Date.now(), value }
    return value
  } catch (error) {
    console.warn('[ISLAND_MARKET]: could not read the market contract', error?.shortMessage || error?.message)
    return null
  }
}

// --- Reads ---

/** The open, unpaid purchase holding an island, if any. */
const openTrade = async (db, plotId, { lock = false } = {}) => {
  const [[trade]] = await db.execute(`SELECT * FROM island_trades WHERE plot_id = ? AND tx_hash IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`, [plotId, now()])
  return trade ?? null
}

const ownerOf = async (db, plotId, { lock = false } = {}) => {
  const [[row]] = await db.execute(`SELECT owner_address FROM island_plots WHERE plot_id = ?${lock ? ' FOR UPDATE' : ''}`, [plotId])
  return row?.owner_address ?? null
}

const tradeView = (trade) =>
  trade && { orderId: `0x${trade.id}`, plot: trade.plot_id, seller: trade.seller_address, buyer: trade.buyer_address, priceWei: trade.price_wei, market: trade.market_address, chainId: trade.network_id, expiresAt: Number(trade.expires_at), paid: Boolean(trade.tx_hash) }

const plotView = (plotId) => {
  const plot = findPlot(plotId)
  return { plot: plotId, tier: plot?.tier ?? null, tierName: plot ? PLOT_TIERS[plot.tier]?.name : null }
}

/** One deal in an island's history, as the page gets it. */
const dealView = (row) => ({
  ...plotView(row.plot_id),
  kind: row.kind,
  from: row.from_address,
  to: row.to_address,
  priceWei: row.price_wei,
  priceUsd: row.price_usd === null ? null : Number(row.price_usd),
  networkId: row.network_id === null ? null : Number(row.network_id),
  at: Number(row.created_at),
})

/**
 * Every deal islands have been through, newest first (all islands, or `plot` alone), and for each
 * tier its first price, last sale and how many sales: what the history tab lists and charts.
 * First sales are priced in USD at the shop's price; resales in LYX, with their USD value then.
 */
export async function readDeals(db, { plot = null } = {}) {
  const plotId = plot === null || plot === undefined || plot === '' ? null : Number(plot)
  if (plotId !== null && !findPlot(plotId)) throw new LayoutError('There is no such island', 404)
  const [rows] = await db.execute(
    `SELECT plot_id, from_address, to_address, kind, price_wei, price_usd, network_id, created_at FROM island_plot_history
     ${plotId === null ? '' : 'WHERE plot_id = ?'} ORDER BY created_at DESC, id DESC LIMIT ${DEALS_SHOWN}`,
    plotId === null ? [] : [plotId],
  )
  const deals = rows.map(dealView)
  const tiers = Object.fromEntries(
    Object.entries(PLOT_TIERS).map(([tier, { name, priceUsd }]) => {
      const sold = deals.filter((deal) => deal.tier === tier && deal.kind !== 'gift' && deal.priceUsd !== null)
      const resales = sold.filter((deal) => deal.kind === 'sale')
      return [tier, { name, firstPriceUsd: priceUsd, lastUsd: sold[0]?.priceUsd ?? null, sales: sold.length, resales: resales.length }]
    }),
  )
  return { plot: plotId, deals, tiers }
}

/** How many decorations a saved layout holds (its objects JSON), 0 when there's none or it won't read. */
const countObjects = (json) => {
  try {
    return JSON.parse(json || '[]').length
  } catch {
    return 0
  }
}

/** LYX's USD price now, or null if it can't be had (the deal still goes through, unpriced in USD). */
async function lyxUsd() {
  try {
    return await coinPrice(paymentChain(MARKET_CHAIN_ID))
  } catch {
    return null
  }
}

/**
 * What the market shows: islands for sale, recent sales and transfers, every owned island with its
 * owner, the market's figures (cheapest listing, last sale, LYX traded, owners), the contract and
 * its fee, whether transfers are on, and, for `wallet`, the offers they've made and the ones on
 * their islands.
 */
export async function readMarket(db, wallet) {
  const at = now()
  const address = await readMarketAddress(db)
  const [[listings], [sales], [owned], [resales], contract, usd, transfers] = await Promise.all([
    db.execute(
      `SELECT l.plot_id, l.seller_address, l.price_wei, l.created_at, p.name, p.level, ly.objects,
         (SELECT COUNT(*) FROM island_trades t WHERE t.plot_id = l.plot_id AND t.tx_hash IS NULL AND t.expires_at > ?) AS held
       FROM island_listings l JOIN island_plots p ON p.plot_id = l.plot_id AND p.owner_address = l.seller_address
       LEFT JOIN island_layouts ly ON ly.plot_id = l.plot_id
       ORDER BY l.created_at DESC`,
      [at],
    ),
    db.execute(`SELECT plot_id, from_address, to_address, kind, price_wei, price_usd, network_id, created_at FROM island_plot_history ORDER BY created_at DESC, id DESC LIMIT ${SALES_SHOWN}`),
    db.execute('SELECT p.plot_id, p.owner_address, p.name, p.level, p.acquired_at, ly.objects FROM island_plots p LEFT JOIN island_layouts ly ON ly.plot_id = p.plot_id ORDER BY p.plot_id'),
    db.execute("SELECT plot_id, price_wei, price_usd, created_at FROM island_plot_history WHERE kind = 'sale' ORDER BY created_at DESC, id DESC"),
    readMarketContract(address),
    lyxUsd(),
    readTransfersOpen(db),
  ])
  const result = {
    market: address ? { address, chainId: MARKET_CHAIN_ID, feeBps: contract?.feeBps ?? null } : null,
    transfers,
    listings: listings.map((row) => ({
      ...plotView(row.plot_id),
      name: row.name,
      level: Number(row.level) || 1,
      seller: row.seller_address,
      priceWei: row.price_wei,
      objects: countObjects(row.objects),
      listedAt: Number(row.created_at),
      held: Number(row.held) > 0,
    })),
    sales: sales.map(dealView),
    owners: owned.map((row) => ({
      ...plotView(row.plot_id),
      name: row.name,
      level: Number(row.level) || 1,
      owner: row.owner_address,
      objects: countObjects(row.objects),
      since: row.acquired_at ? Number(row.acquired_at) : null,
    })),
  }
  // The market's figures: the cheapest island anyone can buy now, the last sale between players,
  // and everything traded between them, in LYX and in USD at the time
  const buyable = result.listings.filter((listing) => !listing.held)
  const floor = buyable.reduce((cheapest, listing) => (cheapest === null || BigInt(listing.priceWei) < BigInt(cheapest) ? listing.priceWei : cheapest), null)
  const last = resales[0]
  result.stats = {
    islands: PLOTS.length,
    owned: owned.length,
    owners: new Set(owned.map((row) => row.owner_address)).size,
    listed: result.listings.length,
    floorWei: floor,
    resales: resales.length,
    volumeWei: resales.reduce((total, row) => total + BigInt(row.price_wei || 0), 0n).toString(),
    volumeUsd: resales.reduce((total, row) => total + Number(row.price_usd || 0), 0),
    lastSale: last ? { plot: last.plot_id, priceWei: last.price_wei, priceUsd: last.price_usd === null ? null : Number(last.price_usd), at: Number(last.created_at) } : null,
    lyxUsd: usd,
  }

  const me = normalizeAddress(wallet || '')
  if (isEvmAddress(me)) {
    const [[made], [received]] = await Promise.all([
      db.execute("SELECT * FROM island_offers WHERE buyer_address = ? AND status IN ('open', 'accepted') ORDER BY updated_at DESC", [me]),
      db.execute(
        "SELECT o.* FROM island_offers o JOIN island_plots p ON p.plot_id = o.plot_id AND p.owner_address = ? WHERE o.status IN ('open', 'accepted') ORDER BY o.updated_at DESC",
        [me],
      ),
    ])
    const offerIds = [...made, ...received].filter((row) => row.status === 'accepted').map((row) => row.id)
    const trades = new Map()
    if (offerIds.length) {
      const [rows] = await db.query('SELECT * FROM island_trades WHERE offer_id IN (?) ORDER BY created_at DESC', [offerIds])
      for (const row of rows) if (!trades.has(row.offer_id)) trades.set(row.offer_id, row)
    }
    const offerView = (row) => {
      const trade = trades.get(row.id)
      // An accepted offer whose day to pay ran out is over: the owner can take another
      const lapsed = row.status === 'accepted' && (!trade || (!trade.tx_hash && Number(trade.expires_at) <= at))
      return { id: Number(row.id), ...plotView(row.plot_id), buyer: row.buyer_address, seller: row.seller_address, priceWei: row.price_wei, status: lapsed ? 'lapsed' : row.status, createdAt: Number(row.created_at), trade: lapsed ? null : tradeView(trade) }
    }
    result.mine = { made: made.map(offerView), received: received.map(offerView) }
  }
  return result
}

// --- Signed actions ---

/**
 * Does one signed market action (lib/islandMarketMessage's list) for the wallet that signed it.
 * @param {Object} body `{ action, address, signedAt, signature, chainId?, plot?, priceWei?, to?, offer? }`
 */
export async function islandMarketAction(db, body, verifySignature) {
  const action = MARKET_ACTIONS.includes(body?.action) ? body.action : null
  if (!action) throw new LayoutError('Unknown market action')
  const address = normalizeAddress(body?.address)
  if (!isEvmAddress(address)) throw new LayoutError('A valid wallet address is required')
  const signedAt = Number(body?.signedAt)
  if (!Number.isInteger(signedAt) || Math.abs(now() - signedAt) > LAYOUT_SIGNATURE_TTL) throw new LayoutError('That signature is too old, sign again')
  if (typeof body?.signature !== 'string' || !body.signature || body.signature.length > 16384) throw new LayoutError('A wallet signature is required')

  const plot = ['list', 'delist', 'gift', 'offer'].includes(action) ? findPlot(body?.plot) : null
  if (['list', 'delist', 'gift', 'offer'].includes(action) && !plot) throw new LayoutError('That island does not exist')
  const priceWei = ['list', 'offer'].includes(action) ? readPrice(body?.priceWei).toString() : undefined
  const to = action === 'gift' ? normalizeAddress(body?.to) : undefined
  if (action === 'gift' && !isEvmAddress(to)) throw new LayoutError('Enter the wallet to transfer it to (0x…)')
  if (action === 'gift' && !(await readTransfersOpen(db))) throw new LayoutError('Island transfers are turned off right now', 403)
  const offer = ['accept', 'decline', 'withdraw'].includes(action) ? Number(body?.offer) : undefined
  if (offer !== undefined && !(Number.isInteger(offer) && offer > 0)) throw new LayoutError('That offer does not exist')

  const message = islandMarketMessage({ action, address, signedAt, plot: plot?.id, priceWei, to, offer })
  if (!(await verifySignature(address, message, body.signature, { chainId: body.chainId }))) throw new LayoutError('That signature does not match this wallet', 401)

  const result = await applyAction(db, { action, address, plot, priceWei, to, offer })
  await logSignature(db, { action, address, message, signature: body.signature, plot: plot?.id ?? null, offer: offer ?? null, result })
  return result
}

/**
 * Keeps the signed message and its signature once the action it authorized has gone through, so
 * any listing, offer, acceptance or transfer can be proven later to have come from that wallet. The
 * action has already happened by now, so a failed write is reported rather than undoing it.
 */
async function logSignature(db, { action, address, message, signature, plot, offer, result }) {
  // A new offer only has its id once it is made
  const offerId = offer ?? result?.offer?.id ?? null
  try {
    await db.execute(
      'INSERT INTO island_market_signatures (action, wallet_address, plot_id, offer_id, message, signature, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [action, address, plot, offerId, message, signature, now()],
    )
  } catch (error) {
    console.error('[island market] could not log a signature:', error?.message || error)
  }
}

/** Does a verified market action. */
async function applyAction(db, { action, address, plot, priceWei, to, offer }) {
  if (action === 'offer') return makeOffer(db, address, plot.id, priceWei)
  if (action === 'withdraw') return withdrawOffer(db, address, offer)
  if (action === 'accept') return acceptOffer(db, address, offer)
  if (action === 'decline') return declineOffer(db, address, offer)

  // The owner's own island, and not held by someone paying for it
  if ((await ownerOf(db, plot.id)) !== address) throw new LayoutError('Only the island’s owner can do that', 403)
  if (await openTrade(db, plot.id)) throw new LayoutError('Someone is paying for this island right now; try again once that’s done or lapsed', 409)
  if (action === 'gift') return transferIsland(db, { plotId: plot.id, from: address, to })
  const at = now()
  if (action === 'list') {
    await db.execute(
      'INSERT INTO island_listings (plot_id, seller_address, price_wei, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE seller_address = VALUES(seller_address), price_wei = VALUES(price_wei), updated_at = VALUES(updated_at)',
      [plot.id, address, priceWei, at, at],
    )
    return { listed: { plot: plot.id, priceWei } }
  }
  await db.execute('DELETE FROM island_listings WHERE plot_id = ?', [plot.id])
  return { delisted: plot.id }
}

async function makeOffer(db, buyer, plotId, priceWei) {
  const owner = await ownerOf(db, plotId)
  if (!owner) throw new LayoutError('Nobody owns that island yet: buy it from the island shop instead', 409)
  if (owner === buyer) throw new LayoutError('It’s already yours')
  const at = now()
  const [[open]] = await db.execute("SELECT id FROM island_offers WHERE plot_id = ? AND buyer_address = ? AND status = 'open'", [plotId, buyer])
  if (open) {
    await db.execute('UPDATE island_offers SET price_wei = ?, seller_address = ?, updated_at = ? WHERE id = ?', [priceWei, owner, at, open.id])
    return { offer: { id: Number(open.id), plot: plotId, priceWei, updated: true } }
  }
  const [inserted] = await db.execute("INSERT INTO island_offers (plot_id, buyer_address, seller_address, price_wei, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'open', ?, ?)", [plotId, buyer, owner, priceWei, at, at])
  return { offer: { id: Number(inserted.insertId), plot: plotId, priceWei } }
}

async function withdrawOffer(db, buyer, offerId) {
  const [[offer]] = await db.execute('SELECT * FROM island_offers WHERE id = ?', [offerId])
  if (!offer || offer.buyer_address !== buyer) throw new LayoutError('That offer does not exist', 404)
  if (!['open', 'accepted'].includes(offer.status)) throw new LayoutError('That offer is already over')
  const at = now()
  await db.execute("UPDATE island_offers SET status = 'withdrawn', updated_at = ? WHERE id = ?", [at, offerId])
  // An accepted offer held the island for this buyer: let it go
  await db.execute('UPDATE island_trades SET expires_at = ? WHERE offer_id = ? AND tx_hash IS NULL AND expires_at > ?', [at - 1, offerId, at])
  return { withdrawn: offerId }
}

async function declineOffer(db, owner, offerId) {
  const [[offer]] = await db.execute('SELECT * FROM island_offers WHERE id = ?', [offerId])
  if (!offer || (await ownerOf(db, offer.plot_id)) !== owner) throw new LayoutError('That offer does not exist', 404)
  if (offer.status !== 'open') throw new LayoutError('Only an open offer can be declined')
  await db.execute("UPDATE island_offers SET status = 'declined', updated_at = ? WHERE id = ?", [now(), offerId])
  return { declined: offerId }
}

/** The owner accepts an offer: the buyer gets a day to pay, and the island is held for them. */
async function acceptOffer(db, owner, offerId) {
  const market = await readMarketAddress(db)
  if (!market) throw new LayoutError('Island trading is not set up yet', 503)
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [[offer]] = await connection.execute('SELECT * FROM island_offers WHERE id = ? FOR UPDATE', [offerId])
    if (!offer || (await ownerOf(connection, offer.plot_id, { lock: true })) !== owner) throw new LayoutError('That offer does not exist', 404)
    if (offer.status !== 'open') throw new LayoutError('Only an open offer can be accepted')
    if (await openTrade(connection, offer.plot_id, { lock: true })) throw new LayoutError('Someone is paying for this island right now; try again once that’s done or lapsed', 409)
    const at = now()
    const id = randomBytes(32).toString('hex')
    await connection.execute(
      'INSERT INTO island_trades (id, plot_id, seller_address, buyer_address, price_wei, offer_id, market_address, network_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, offer.plot_id, owner, offer.buyer_address, offer.price_wei, offer.id, market, MARKET_CHAIN_ID, at, at + OFFER_HOLD_SECONDS],
    )
    await connection.execute("UPDATE island_offers SET status = 'accepted', updated_at = ? WHERE id = ?", [at, offer.id])
    await connection.commit()
    return { accepted: { offer: Number(offer.id), orderId: `0x${id}`, expiresAt: at + OFFER_HOLD_SECONDS } }
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
}

// --- Buying ---

/**
 * Opens (or hands back) the purchase a buyer pays: for a listed island (`plot`), held for them 15
 * minutes, or for their accepted offer (`offer`). Returns what the contract call needs.
 * @param {Object} body `{ buyer, plot }` or `{ buyer, offer }`
 */
export async function quoteIslandTrade(db, body) {
  const buyer = normalizeAddress(body?.buyer)
  if (!isEvmAddress(buyer)) throw new LayoutError('A valid wallet address is required')
  const market = await readMarketAddress(db)
  if (!market) throw new LayoutError('Island trading is not set up yet', 503)
  const at = now()

  if (body?.offer !== undefined && body?.offer !== null) {
    const [[trade]] = await db.execute('SELECT * FROM island_trades WHERE offer_id = ? AND buyer_address = ? AND tx_hash IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1', [Number(body.offer), buyer, at])
    if (!trade) throw new LayoutError('That offer isn’t waiting for your payment (it may have lapsed)', 409)
    return tradeView(trade)
  }

  const plot = findPlot(body?.plot)
  if (!plot) throw new LayoutError('That island does not exist')
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [[listing]] = await connection.execute('SELECT * FROM island_listings WHERE plot_id = ? FOR UPDATE', [plot.id])
    const owner = await ownerOf(connection, plot.id, { lock: true })
    if (!listing || listing.seller_address !== owner) throw new LayoutError('That island isn’t for sale', 409)
    if (owner === buyer) throw new LayoutError('It’s already yours')
    const held = await openTrade(connection, plot.id, { lock: true })
    if (held) {
      await connection.rollback()
      // A retry gets the buyer's own hold back; anyone else waits for it to be paid or to lapse
      if (held.buyer_address === buyer && held.price_wei === listing.price_wei && !held.offer_id) return tradeView(held)
      throw new LayoutError('Someone is buying this island right now, try again in a few minutes', 409)
    }
    const id = randomBytes(32).toString('hex')
    await connection.execute(
      'INSERT INTO island_trades (id, plot_id, seller_address, buyer_address, price_wei, offer_id, market_address, network_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)',
      [id, plot.id, owner, buyer, listing.price_wei, market, MARKET_CHAIN_ID, at, at + LISTING_HOLD_SECONDS],
    )
    await connection.commit()
    return tradeView({ id, plot_id: plot.id, seller_address: owner, buyer_address: buyer, price_wei: listing.price_wei, market_address: market, network_id: MARKET_CHAIN_ID, expires_at: at + LISTING_HOLD_SECONDS, tx_hash: null })
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
}

/** Lets go of a listing's hold its buyer won't pay after all (they declined in their wallet). */
export async function releaseIslandTrade(db, body) {
  const buyer = normalizeAddress(body?.buyer)
  const id = String(body?.orderId ?? '').toLowerCase().replace(/^0x/, '')
  if (!TRADE_ID_RE.test(id) || !isEvmAddress(buyer)) throw new LayoutError('A purchase and its buyer are required')
  const at = now()
  const [released] = await db.execute('UPDATE island_trades SET expires_at = ? WHERE id = ? AND buyer_address = ? AND offer_id IS NULL AND tx_hash IS NULL AND expires_at > ?', [at - 1, id, buyer, at])
  return { released: released.affectedRows > 0 }
}

/** The `Paid` log a transaction left for this trade, checked against it; throws when it doesn't match. */
async function readPaid(trade, txHash) {
  const provider = await getServerProvider(trade.network_id)
  if (!provider) throw new LayoutError('LUKSO cannot be reached right now, try again shortly', 503)
  const receipt = await provider.getTransactionReceipt(txHash)
  if (!receipt) throw new LayoutError('That payment is not confirmed yet, try again in a moment', 404)
  if (receipt.status !== 1) throw new LayoutError('That payment failed onchain')
  const log = receipt.logs.find((entry) => sameAddress(entry.address, trade.market_address) && entry.topics[0] === PAID_TOPIC && entry.topics[1]?.toLowerCase() === `0x${trade.id}`)
  if (!log) throw new LayoutError('That transaction is not a payment for this island')
  const buyer = ethers.dataSlice(log.topics[2], 12)
  const seller = ethers.dataSlice(log.topics[3], 12)
  const [amount] = ethers.AbiCoder.defaultAbiCoder().decode(['uint256', 'uint256'], log.data)
  if (!sameAddress(buyer, trade.buyer_address)) throw new LayoutError('That payment came from another wallet')
  if (!sameAddress(seller, trade.seller_address)) throw new LayoutError('That payment went to someone else')
  if (amount < BigInt(trade.price_wei)) throw new LayoutError('That payment is less than the price')
  if ((await blockTime(provider, receipt.blockNumber)) < Number(trade.created_at) - CLOCK_SKEW_SECONDS) throw new LayoutError('That payment was sent before this purchase was opened')
}

/**
 * Checks the payment for a purchase and moves the island to its buyer. Safe to repeat. Expiry isn't
 * enforced here: the seller has been paid, and honouring that beats refusing it over minutes.
 */
export async function confirmIslandTrade(db, body) {
  const id = String(body?.orderId ?? '').toLowerCase().replace(/^0x/, '')
  if (!TRADE_ID_RE.test(id) || !isTxHash(body?.txHash)) throw new LayoutError('A purchase and its transaction are required')
  const txHash = body.txHash.toLowerCase()
  const [[trade]] = await db.execute('SELECT * FROM island_trades WHERE id = ?', [id])
  if (!trade) throw new LayoutError('That purchase does not exist', 404)
  const done = () => ({ plot: trade.plot_id, owner: trade.buyer_address })
  if (trade.tx_hash) {
    if (trade.tx_hash === txHash) return done()
    throw new LayoutError('That purchase is already paid by another transaction', 409)
  }
  await readPaid(trade, txHash)
  // The sale's USD value today, for the history's chart; read before the transaction holds locks
  const rate = await lyxUsd()
  const priceUsd = rate === null ? null : Math.round(Number(ethers.formatEther(trade.price_wei)) * rate * 100) / 100

  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [marked] = await connection.execute('UPDATE island_trades SET tx_hash = ?, paid_at = ? WHERE id = ? AND tx_hash IS NULL', [txHash, now(), id])
    if (!marked.affectedRows) {
      await connection.rollback()
      const [[current]] = await db.execute('SELECT tx_hash FROM island_trades WHERE id = ?', [id])
      if (current?.tx_hash === txHash) return done()
      throw new LayoutError('That purchase is already paid by another transaction', 409)
    }
    // The hold kept the island the seller's; if it somehow isn't, the seller was paid for nothing
    if ((await ownerOf(connection, trade.plot_id, { lock: true })) !== trade.seller_address) {
      throw new LayoutError('This island changed hands before your payment landed. Contact Hup support with your transaction.', 409)
    }
    await transferPlot(connection, { plotId: trade.plot_id, from: trade.seller_address, to: trade.buyer_address, kind: 'sale', priceWei: trade.price_wei, priceUsd, txHash, offerId: trade.offer_id })
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    if (error?.code === 'ER_DUP_ENTRY') throw new LayoutError('That transaction already paid for another purchase', 409)
    throw error
  } finally {
    connection.release()
  }
  return done()
}

/**
 * Transfers an island to another wallet, free (the admin's switch is checked before the signature):
 * furnished, the same way a sale moves it, then tells the new owner.
 */
async function transferIsland(db, { plotId, from, to }) {
  if (sameAddress(to, from)) throw new LayoutError('It’s already yours')
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    // Checked again under lock: a buyer may have started paying since
    if (await openTrade(connection, plotId, { lock: true })) throw new LayoutError('Someone is paying for this island right now; try again once that’s done or lapsed', 409)
    await transferPlot(connection, { plotId, from, to, kind: 'gift' })
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
  await notifyTransfer(db, { plotId, from, to })
  return { transferred: { plot: plotId, to } }
}

/** Tells a wallet an island was transferred to it. Best effort: the island is already theirs. */
async function notifyTransfer(db, { plotId, from, to }) {
  const short = `${from.slice(0, 6)}...${from.slice(-4)}`
  try {
    await db.execute(
      `INSERT INTO notifications (recipient_wallet_address, actor_wallet_address, action_type, entity_type, entity_id, network_id, tx_hash, title, message, action_url, data, push_status, email_status)
       VALUES (?, ?, 'island_gift_received', 'user', ?, ?, NULL, 'Island on Hup Island', ?, '/islands', ?, 'pending', 'skipped')`,
      [to, from, from, MARKET_CHAIN_ID, `${short} transferred Island #${plotId} to you on Hup Island. It's yours now, furnished.`, JSON.stringify({ from, plot: plotId, transfer: true, offchain: true })],
    )
  } catch (error) {
    console.warn('[ISLAND_TRANSFER_NOTIFY]:', error.message)
  }
}

/**
 * Moves an island to its new owner, furnished: its listing ends, open offers on it close (the one a
 * sale paid is done), legendary finds come off its layout (they stay the seller's), and the move is
 * kept in its history. Inside the caller's transaction when `db` is a connection.
 */
async function transferPlot(db, { plotId, from, to, kind, priceWei = null, priceUsd = null, txHash = null, offerId = null }) {
  const at = now()
  const [moved] = await db.execute('UPDATE island_plots SET owner_address = ?, acquired_at = ? WHERE plot_id = ? AND owner_address = ?', [to, at, plotId, from])
  if (!moved.affectedRows) throw new LayoutError('Only the island’s owner can do that', 403)
  await db.execute('DELETE FROM island_listings WHERE plot_id = ?', [plotId])
  if (offerId) await db.execute("UPDATE island_offers SET status = 'done', updated_at = ? WHERE id = ?", [at, offerId])
  await db.execute("UPDATE island_offers SET status = 'closed', updated_at = ? WHERE plot_id = ? AND status IN ('open', 'accepted')", [at, plotId])
  const [[layout]] = await db.execute('SELECT objects FROM island_layouts WHERE plot_id = ?', [plotId])
  if (layout) {
    let objects = []
    try {
      objects = JSON.parse(layout.objects || '[]')
    } catch {
      objects = []
    }
    const kept = objects.filter((object) => !findTreasure(object?.item))
    if (kept.length !== objects.length) await db.execute('UPDATE island_layouts SET objects = ?, updated_by = ? WHERE plot_id = ?', [JSON.stringify(kept), to, plotId])
  }
  await db.execute(
    'INSERT INTO island_plot_history (plot_id, from_address, to_address, kind, price_wei, price_usd, network_id, tx_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [plotId, from, to, kind, priceWei, priceUsd, priceWei === null ? null : MARKET_CHAIN_ID, txHash, at],
  )
}
