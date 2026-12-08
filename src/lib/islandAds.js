/**
 * @file lib/islandAds.js
 * @description Hup Island ads on the beach billboard. Server-only.
 *
 * An advertiser saves the ad as a draft (picture, title, link and the weeks it runs, from
 * config/islandAds.js's bookable weeks), then buys it through the island shop like an island:
 * lib/islandShop.js quotes kind 'ad' with the draft's id (quoteAd), the buyer pays the treasury in
 * one transfer, and confirming it books the weeks (grantAd). While a quote is open its weeks are
 * held for that buyer, so two advertisers can't pay for the same week. A paid ad waits for the
 * admin's review: nothing shows on the island until it is approved. A rejected ad frees its weeks,
 * and the admin refunds it by hand and records the transfer.
 */

import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { LayoutError } from '@/lib/islandLayout'
import { DEFAULT_AD_WEEK_USD, bookableWeeks, currentWeek, normalizeAdImage, normalizeAdLink, normalizeAdTitle, normalizeAdWeeks } from '@/config/islandAds'
import { isTxHash } from '@/lib/onchainPayment'

// An unpaid draft older than this is cleared when its advertiser saves another
const DRAFT_TTL_SECONDS = 24 * 60 * 60
const ADMIN_LIST_LIMIT = 200

const now = () => Math.floor(Date.now() / 1000)
const missing = (error) => error?.code === 'ER_NO_SUCH_TABLE'
/** A DATE column as 'YYYY-MM-DD' (mysql2 may hand back a Date or a string). */
const dayText = (value) => (value instanceof Date ? `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}` : String(value).slice(0, 10))
const weeksOf = (row) => String(row.weeks || '').split(',').filter(Boolean)

// --- Price ---

/** The price of one week on the billboard, in USD (the admin's setting). */
export async function readAdPrice(db) {
  const [[row]] = await db.execute("SELECT value FROM island_settings WHERE name = 'ad_week_usd'").catch((error) => {
    if (missing(error)) return [[null]]
    throw error
  })
  const usd = Number(row?.value)
  return Number.isFinite(usd) && usd > 0 ? usd : DEFAULT_AD_WEEK_USD
}

/** Sets the weekly price, in USD. */
export async function setAdPrice(db, value) {
  const usd = Math.round(Number(value) * 100) / 100
  if (!Number.isFinite(usd) || usd < 1 || usd > 100_000) throw new LayoutError('Enter a weekly price between $1 and $100,000')
  await db.execute("INSERT INTO island_settings (name, value, updated_at) VALUES ('ad_week_usd', ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)", [String(usd), now()])
  return usd
}

// --- Weeks taken ---

/**
 * The weeks no one else can book: those a paid ad holds, and those held by other advertisers'
 * open quotes. `buyer`'s own open quotes don't count, so a retry after declining in the wallet
 * isn't told their own hold is someone else's.
 */
async function takenWeeks(db, buyer = '') {
  const [[booked], [held]] = await Promise.all([
    db.execute('SELECT week FROM island_ad_weeks WHERE week >= ?', [currentWeek()]),
    db.execute(
      `SELECT a.weeks FROM island_orders o JOIN island_ads a ON a.id = o.items
       WHERE o.kind = 'ad' AND o.tx_hash IS NULL AND o.expires_at > ? AND o.buyer_address <> ?`,
      [now(), buyer],
    ),
  ])
  return new Set([...booked.map((row) => dayText(row.week)), ...held.flatMap(weeksOf)])
}

// --- Reads ---

const adView = (row) => ({
  id: Number(row.id),
  title: row.title,
  image: row.image_url,
  link: row.link_url || null,
  weeks: weeksOf(row),
  status: row.status,
  priceUsd: row.price_usd === null ? null : Number(row.price_usd),
  note: row.note || null,
  refundTx: row.refund_tx || null,
  paidAt: row.paid_at ? Number(row.paid_at) : null,
})

/**
 * What the billboard and its card show: the ad running this week (approved ones only), the weekly
 * price, which bookable weeks are taken, and for `wallet` the ads they've paid for.
 */
export async function readAdBoard(db, wallet) {
  const price = await readAdPrice(db)
  const weeks = bookableWeeks()
  try {
    const [[running], taken] = await Promise.all([
      db.execute("SELECT a.* FROM island_ad_weeks w JOIN island_ads a ON a.id = w.ad_id AND a.status = 'approved' WHERE w.week = ?", [currentWeek()]),
      takenWeeks(db),
    ])
    const result = { ready: true, weekUsd: price, week: currentWeek(), weeks, taken: weeks.filter((week) => taken.has(week)), ad: running[0] ? adView(running[0]) : null, buyer: running[0]?.buyer_address ?? null }
    const me = normalizeAddress(wallet || '')
    if (isEvmAddress(me)) {
      const [mine] = await db.execute("SELECT * FROM island_ads WHERE buyer_address = ? AND status <> 'draft' ORDER BY created_at DESC LIMIT 20", [me])
      result.mine = mine.map(adView)
    }
    return result
  } catch (error) {
    // Before the ads migration the billboard just invites advertisers, with nothing bookable
    if (missing(error)) return { ready: false, weekUsd: price, week: currentWeek(), weeks, taken: [], ad: null, buyer: null }
    throw error
  }
}

// --- Buying ---

/**
 * Saves an ad as a draft for its advertiser to pay: checked, and its weeks still free.
 * @param {Object} body `{ buyer, title, image, link, weeks }`
 */
export async function createAdDraft(db, body) {
  const buyer = normalizeAddress(body?.buyer)
  if (!isEvmAddress(buyer)) throw new LayoutError('Connect a wallet first')
  const title = normalizeAdTitle(body?.title)
  const image = normalizeAdImage(body?.image)
  const link = normalizeAdLink(body?.link)
  const weeks = normalizeAdWeeks(body?.weeks)
  const taken = await takenWeeks(db, buyer)
  const clash = weeks.find((week) => taken.has(week))
  if (clash) throw new LayoutError(`The week of ${clash} is already booked`, 409)
  const at = now()
  await db.execute("DELETE FROM island_ads WHERE buyer_address = ? AND status = 'draft' AND created_at < ?", [buyer, at - DRAFT_TTL_SECONDS])
  const [inserted] = await db.execute("INSERT INTO island_ads (buyer_address, title, image_url, link_url, weeks, status, created_at) VALUES (?, ?, ?, ?, ?, 'draft', ?)", [buyer, title, image, link, weeks.join(','), at])
  return { id: Number(inserted.insertId), weeks, priceUsd: (await readAdPrice(db)) * weeks.length }
}

/**
 * Prices a draft for lib/islandShop.js's quote: the buyer's own unpaid draft, every week still
 * free. Returns the order's USD price and items (the draft's id).
 */
export async function quoteAd(db, buyer, items) {
  const id = Number(Array.isArray(items) ? items[0] : null)
  if (!Number.isInteger(id) || id <= 0) throw new LayoutError('Save the ad first')
  const [[ad]] = await db.execute('SELECT * FROM island_ads WHERE id = ?', [id])
  if (!ad || ad.buyer_address !== buyer) throw new LayoutError('That ad does not exist', 404)
  if (ad.status !== 'draft') throw new LayoutError('That ad is already paid for', 409)
  const weeks = normalizeAdWeeks(weeksOf(ad))
  const taken = await takenWeeks(db, buyer)
  const clash = weeks.find((week) => taken.has(week))
  if (clash) throw new LayoutError(`The week of ${clash} was just booked by someone else`, 409)
  return { priceUsd: (await readAdPrice(db)) * weeks.length, items: [String(id)] }
}

/**
 * Books a paid ad's weeks and sends it for review, inside the shop's confirm transaction. The quote
 * held the weeks, so a clash means a hold lapsed and another advertiser paid first.
 */
export async function grantAd(connection, order) {
  const id = Number(String(order.items).split(',')[0])
  const [[ad]] = await connection.execute('SELECT * FROM island_ads WHERE id = ? FOR UPDATE', [id])
  if (!ad || ad.buyer_address !== order.buyer_address) throw new LayoutError('That ad no longer exists. Contact Hup support for a refund.', 409)
  for (const week of weeksOf(ad)) {
    try {
      await connection.execute('INSERT INTO island_ad_weeks (week, ad_id) VALUES (?, ?)', [week, id])
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') throw new LayoutError(`Someone else booked the week of ${week} first. Contact Hup support for a refund.`, 409)
      throw error
    }
  }
  await connection.execute("UPDATE island_ads SET status = 'review', order_id = ?, price_usd = ?, paid_at = ? WHERE id = ?", [order.id, order.price_usd, now(), id])
}

// --- Admin ---

/**
 * Every paid ad, newest first, with the weekly price and what ads have brought in. Each carries
 * its payment (network, amount, transfer), so a rejected one can be refunded in the same coin.
 */
export async function listAdsForAdmin(db) {
  const [rows] = await db.execute(
    `SELECT a.*, o.network_id, o.amount_wei, o.tx_hash AS paid_tx FROM island_ads a LEFT JOIN island_orders o ON o.id = a.order_id
     WHERE a.status <> 'draft' ORDER BY a.paid_at DESC, a.id DESC LIMIT ${ADMIN_LIST_LIMIT}`,
  )
  const ads = rows.map((row) => ({
    ...adView(row),
    buyer: row.buyer_address,
    orderId: row.order_id,
    reviewedAt: row.reviewed_at ? Number(row.reviewed_at) : null,
    payment: row.paid_tx ? { networkId: Number(row.network_id), amountWei: String(row.amount_wei), txHash: row.paid_tx } : null,
  }))
  const kept = ads.filter((ad) => ad.status !== 'rejected' || !ad.refundTx)
  return {
    weekUsd: await readAdPrice(db),
    week: currentWeek(),
    ads,
    stats: { waiting: ads.filter((ad) => ad.status === 'review').length, earnedUsd: kept.reduce((total, ad) => total + (ad.priceUsd ?? 0), 0) },
  }
}

/** Approves an ad, or rejects one (paid or already running), freeing its weeks. */
export async function reviewAd(db, { id, approve, note = '' }) {
  const adId = Number(id)
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const [[ad]] = await connection.execute('SELECT * FROM island_ads WHERE id = ? FOR UPDATE', [adId])
    if (!ad || ad.status === 'draft') throw new LayoutError('That ad does not exist', 404)
    const at = now()
    if (approve) {
      if (ad.status === 'approved') throw new LayoutError('That ad is already approved')
      // An ad rejected earlier gets its weeks back, if nobody has taken them since
      if (ad.status === 'rejected') {
        for (const week of weeksOf(ad)) {
          await connection.execute('INSERT INTO island_ad_weeks (week, ad_id) VALUES (?, ?)', [week, adId]).catch((error) => {
            throw error?.code === 'ER_DUP_ENTRY' ? new LayoutError(`The week of ${week} is booked by another ad now`, 409) : error
          })
        }
      }
      await connection.execute("UPDATE island_ads SET status = 'approved', note = '', reviewed_at = ? WHERE id = ?", [at, adId])
    } else {
      if (ad.status === 'rejected') throw new LayoutError('That ad is already rejected')
      await connection.execute('DELETE FROM island_ad_weeks WHERE ad_id = ?', [adId])
      await connection.execute("UPDATE island_ads SET status = 'rejected', note = ?, reviewed_at = ? WHERE id = ?", [String(note ?? '').trim().slice(0, 255), at, adId])
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
}

/** Records the transfer that refunded a rejected ad. */
export async function markAdRefunded(db, { id, txHash }) {
  if (!isTxHash(txHash)) throw new LayoutError('Enter the refund transaction hash')
  const [result] = await db.execute("UPDATE island_ads SET refund_tx = ? WHERE id = ? AND status = 'rejected'", [String(txHash).toLowerCase(), Number(id)])
  if (!result.affectedRows) throw new LayoutError('Only a rejected ad can be refunded')
}
