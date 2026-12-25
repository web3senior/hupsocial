/**
 * @file lib/appFeatures.js
 * @description Selling spots in the Featured row of Apps, without a contract. Server-only.
 *
 * It works like lib/premiumShop.js. A quote fixes what a spot costs in one Hup mainnet's own coin,
 * at the dollar price of the moment. The app's owner sends that amount to the treasury in an
 * ordinary transfer, from a wallet or a Universal Profile, and confirming the order checks the
 * transfer onchain (lib/onchainPayment.js) and adds the days. Confirming is safe to repeat: the
 * order remembers its transfer, and a transfer can pay for one order only.
 *
 * `apps.featured_until` is what was bought. `apps.featured` is a reviewer's own pick, which costs
 * nothing and has no end.
 */

import { randomBytes } from 'node:crypto'
import { parseUnits } from 'viem'
import { appChains } from '@/config/contracts'
import { isEvmAddress, normalizeAddress, sameAddress } from '@/lib/address'
import { canFeature, FEATURE } from '@/lib/apps'
import { readId, readLiveApp } from '@/lib/appsServer'
import pool from '@/lib/db'
import { nativePricesFor } from '@/lib/fundServer'
import { blockTime, claimTreasuryReceipt, coinPrice, isTxHash, paymentChain, PaymentError, readPayment } from '@/lib/onchainPayment'

const QUOTE_TTL_S = 15 * 60
const DAY_S = 24 * 60 * 60
// Block times and this server's clock drift apart by seconds, and a real payment must never be
// refused for it
const CLOCK_SKEW_S = 60
const ORDER_ID = /^[a-f\d]{32}$/

const nowSeconds = () => Math.floor(Date.now() / 1000)

/** Where the money goes, or null while this Hup has nowhere to take it. */
const treasury = () => {
  const address = normalizeAddress(process.env.APPS_TREASURY_ADDRESS || process.env.DECORATIONS_TREASURY_ADDRESS || '')
  return isEvmAddress(address) ? address : null
}

/** Whether spots are on sale here, and the dollar price of every coin that pays for one. */
export const readFeatureOffer = async () => {
  if (!treasury()) return { isOpen: false, prices: {} }
  return { isOpen: true, prices: await nativePricesFor(appChains.filter((chain) => !chain.testnet).map((chain) => chain.id)) }
}

/**
 * Prices a spot for an app's owner on one network and opens an order for it.
 * @param {{appId: number, buyer: string, chainId: number}} body
 * @returns {Promise<object>} What the wallet has to send, and where.
 */
export const quoteFeature = async (body) => {
  const to = treasury()
  if (!to) throw new PaymentError(503, 'Featured spots aren’t on sale here yet.')

  const app = readId(body?.appId) && (await readLiveApp(readId(body.appId)))
  if (!app) throw new PaymentError(404, 'This app is not listed any more.')
  if (!sameAddress(app.owner, body.buyer)) throw new PaymentError(403, 'Only the wallet that listed this app can feature it.')
  if (!canFeature(app)) throw new PaymentError(409, 'This app can be featured once a reviewer has looked at it.')

  const chain = paymentChain(body.chainId)
  const usdPerCoin = await coinPrice(chain)
  // Rounded up to a millionth of a coin, fine enough for five dollars of any of them
  const amount = parseUnits((Math.ceil((FEATURE.priceUsd / usdPerCoin) * 1e6) / 1e6).toFixed(6), chain.nativeCurrency.decimals)

  const id = randomBytes(16).toString('hex')
  const createdAt = nowSeconds()
  await pool.execute(
    `INSERT INTO app_feature_orders (id, app_id, buyer, pay_to, network_id, amount_wei, price_usd, coin_usd_price, days, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, app.id, app.owner.toLowerCase(), to, chain.id, amount.toString(), FEATURE.priceUsd, usdPerCoin, FEATURE.days, createdAt, createdAt + QUOTE_TTL_S],
  )
  return { orderId: id, to, chainId: chain.id, amountWei: amount.toString(), expiresAt: createdAt + QUOTE_TTL_S }
}

/**
 * Checks the transfer that pays an order and adds its days to the app's spot.
 *
 * A quote's expiry keeps the browser from paying a stale price, but it is not enforced here: the
 * money has already moved, and refusing a real payment over minutes of price drift is worse than
 * honouring it.
 * @param {{orderId: string, txHash: string}} body
 * @returns {Promise<{appId: number, featuredUntil: number}>}
 */
export const confirmFeature = async (body) => {
  // Never a 404: the browser reads that as "not confirmed yet" and keeps asking
  if (!ORDER_ID.test(String(body?.orderId)) || !isTxHash(body?.txHash)) throw new PaymentError(400, 'An order and its transfer are required.')
  const txHash = body.txHash.toLowerCase()

  const readOrder = async () => (await pool.execute('SELECT * FROM app_feature_orders WHERE id = ?', [body.orderId]))[0][0]
  const paidBy = (order) => {
    if (order.tx_hash !== txHash) throw new PaymentError(409, 'Another transfer already paid for this order.')
    return { appId: order.app_id, featuredUntil: order.featured_until }
  }

  const order = await readOrder()
  if (!order) throw new PaymentError(400, 'That order does not exist.')
  if (order.tx_hash) return paidBy(order)

  const chain = paymentChain(order.network_id)
  const { paid, blockNumber, provider } = await readPayment(chain, txHash, order.buyer, order.pay_to)
  if (paid <= 0n) throw new PaymentError(400, 'That transfer is not a payment from this wallet to Hup.')
  if (paid < BigInt(order.amount_wei)) throw new PaymentError(400, 'That transfer is less than the price.')
  if ((await blockTime(provider, blockNumber)) < order.created_at - CLOCK_SKEW_S) throw new PaymentError(400, 'That transfer was sent before this order was opened.')

  const db = await pool.getConnection()
  try {
    await db.beginTransaction()
    await claimTreasuryReceipt(db, chain.id, txHash, order.pay_to, 'apps')

    // Marks nothing when the same order is confirmed twice at once: whichever was first adds the days
    const [marked] = await db.execute('UPDATE app_feature_orders SET tx_hash = ?, paid_at = ? WHERE id = ? AND tx_hash IS NULL', [txHash, nowSeconds(), order.id])
    if (marked.affectedRows) {
      await db.execute('UPDATE apps SET featured_until = GREATEST(COALESCE(featured_until, 0), ?) + ? WHERE id = ?', [nowSeconds(), order.days * DAY_S, order.app_id])
      await db.execute('UPDATE app_feature_orders o JOIN apps a ON a.id = o.app_id SET o.featured_until = a.featured_until WHERE o.id = ?', [order.id])
    }
    await db.commit()
  } catch (error) {
    await db.rollback().catch(() => {})
    if (error?.code === 'ER_DUP_ENTRY') throw new PaymentError(409, 'That transfer already paid for another order.')
    throw error
  } finally {
    db.release()
  }

  return paidBy(await readOrder())
}
