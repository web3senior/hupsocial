/**
 * @file lib/coinShop.js
 * @description Selling something for a network's own coin without a contract: spots in a Featured row
 * (lib/spotShop.js) and songs made with AI (lib/music/songShop.js). Server-only.
 *
 * It works like lib/premiumShop.js. A quote fixes what the thing costs in one Hup mainnet's own coin,
 * at the dollar price of the moment. The buyer sends that amount to the treasury in an ordinary
 * transfer, from a wallet or a Universal Profile, and settling the order checks the transfer
 * onchain (lib/onchainPayment.js) and hands over what it paid for. Settling is safe to repeat: the order
 * remembers its transfer, and a transfer can pay for one order only, whichever shop it was opened in.
 */

import { randomBytes } from 'node:crypto'
import { parseUnits } from 'viem'
import { appChains } from '@/config/contracts'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import pool from '@/lib/db'
import { nativePricesFor } from '@/lib/fundServer'
import { blockTime, claimTreasuryReceipt, coinPrice, isTxHash, paymentChain, PaymentError, readPayment } from '@/lib/onchainPayment'

const QUOTE_TTL_S = 15 * 60
// Block times and this server's clock drift apart by seconds, and a real payment must never be
// refused for it
const CLOCK_SKEW_S = 60
const ORDER_ID = /^[a-f\d]{32}$/

const nowSeconds = () => Math.floor(Date.now() / 1000)

/** Dollars in a coin, rounded up to a billionth of it: fine enough for a few cents of any of them. */
const amountIn = (chain, priceUsd, usdPerCoin) => parseUnits((Math.ceil((priceUsd / usdPerCoin) * 1e9) / 1e9).toFixed(9), chain.nativeCurrency.decimals)

/**
 * @param {object} shop
 * @param {string} shop.purpose What its transfers paid for, in `treasury_receipts`. No other shop has the same.
 * @param {() => string|undefined} shop.treasury Where the money goes. Empty keeps the shop closed.
 * @param {string} shop.orders The table with the orders.
 * @param {string} shop.closed What to say while it is closed.
 */
export const createCoinShop = ({ purpose, treasury, orders, closed }) => {
  /** Where the money goes, or null while this Hup has nowhere to take it. */
  const payTo = () => {
    const address = normalizeAddress(treasury() || '')
    return isEvmAddress(address) ? address : null
  }

  const isOpen = () => Boolean(payTo())

  /** Whether anything is on sale here, and the dollar price of every coin that pays for it. */
  const readOffer = async () => {
    if (!isOpen()) return { isOpen: false, prices: {} }
    return { isOpen: true, prices: await nativePricesFor(appChains.filter((chain) => !chain.testnet).map((chain) => chain.id)) }
  }

  /**
   * Opens an order on one network.
   * @param {{ buyer: string, chainId: number, priceUsd: number, columns: Object }} wish `columns` is what else the
   *   order's row says about it.
   * @returns {Promise<object>} What the wallet has to send, and where.
   */
  const open = async ({ buyer, chainId, priceUsd, columns }) => {
    const to = payTo()
    if (!to) throw new PaymentError(503, closed)
    const chain = paymentChain(chainId)
    const usdPerCoin = await coinPrice(chain)
    const amount = amountIn(chain, priceUsd, usdPerCoin)

    const id = randomBytes(16).toString('hex')
    const createdAt = nowSeconds()
    const row = {
      id,
      buyer: buyer.toLowerCase(),
      pay_to: to,
      network_id: chain.id,
      amount_wei: amount.toString(),
      price_usd: priceUsd,
      coin_usd_price: usdPerCoin,
      created_at: createdAt,
      expires_at: createdAt + QUOTE_TTL_S,
      ...columns,
    }
    const names = Object.keys(row)
    await pool.execute(`INSERT INTO ${orders} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, Object.values(row))
    return { orderId: id, to, chainId: chain.id, amountWei: amount.toString(), expiresAt: row.expires_at }
  }

  /**
   * Checks the transfer that pays an order, and marks it as paid.
   *
   * A quote's expiry keeps the browser from paying a stale price, but it is not enforced here: the
   * money has already moved, and refusing a real payment over minutes of price drift is worse than
   * honouring it.
   * @param {{orderId: string, txHash: string}} body
   * @param {(db: object, order: object) => Promise<void>} [deliver] Hands over what was paid for, once, in the
   *   same transaction.
   * @returns {Promise<object>} The order's row.
   */
  const settle = async (body, deliver) => {
    // Never a 404: the browser reads that as "not confirmed yet" and keeps asking
    if (!ORDER_ID.test(String(body?.orderId)) || !isTxHash(body?.txHash)) throw new PaymentError(400, 'An order and its transfer are required.')
    const txHash = body.txHash.toLowerCase()

    const readOrder = async () => (await pool.execute(`SELECT * FROM ${orders} WHERE id = ?`, [body.orderId]))[0][0]
    const paidBy = (order) => {
      if (order.tx_hash !== txHash) throw new PaymentError(409, 'Another transfer already paid for this order.')
      return order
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
      await claimTreasuryReceipt(db, chain.id, txHash, order.pay_to, purpose)
      // Marks nothing when the same order is settled twice at once: whichever was first delivers
      const [marked] = await db.execute(`UPDATE ${orders} SET tx_hash = ?, paid_at = ? WHERE id = ? AND tx_hash IS NULL`, [txHash, nowSeconds(), order.id])
      if (marked.affectedRows) await deliver?.(db, order)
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

  return { isOpen, readOffer, open, settle }
}
