/**
 * @file lib/premiumShop.js
 * @description Selling Hup Premium without a contract. Server-only.
 *
 * A quote fixes what a plan costs in one Hup mainnet's own coin, at the USD price of the moment.
 * The buyer sends that amount to the treasury in an ordinary transfer, from a wallet or a Universal
 * Profile, and confirming the order checks the transfer onchain (lib/onchainPayment.js) and adds
 * the plan's time to the recipient's term. Confirming is safe to repeat: the order remembers its
 * transfer, and a transfer can pay for one order only.
 *
 * Terms are written to the premium tables under OFFCHAIN_DEPLOYMENT, so every reader in
 * lib/premiumServer.js sees them with no change. A new term starts from the furthest expiry the
 * account holds anywhere, including a term bought from a legacy HupPremium contract, so nobody
 * loses days they already paid for.
 */

import { randomBytes } from 'node:crypto'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { blockTime, claimTreasuryReceipt, coinPrice, isTxHash, paymentChain, readPayment } from '@/lib/onchainPayment'
import { resolveChain } from '@/lib/chains'
import {
  NATIVE_TOKEN,
  OFFCHAIN_DEPLOYMENT,
  PLAN_IDS,
  PREMIUM_MAX_GRANT_DAYS,
  PREMIUM_MAX_PRICE_USD,
  PREMIUM_MIN_PRICE_USD,
  PREMIUM_QUOTE_TTL_SECONDS,
} from '@/lib/premium'
import { deploymentPin, premiumDeployments, premiumTreasury, readPlans, readPremiumCounts } from '@/lib/premiumServer'

// A transfer stamped this long before its order was created is still accepted: block times and
// this server's clock drift apart by seconds, and a real payment must never be refused for it
const CLOCK_SKEW_SECONDS = 60
// Quotes are rounded up to a millionth of a coin, fine enough for a six-dollar price on any chain
const QUOTE_PRECISION = 1e6
const ORDER_ID_RE = /^[a-f0-9]{32}$/
const ADMIN_ORDER_LIMIT = 50

const { networkId: OFFCHAIN_NETWORK, address: OFFCHAIN_ADDRESS } = OFFCHAIN_DEPLOYMENT

export class PremiumError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

/**
 * A database without 20261118-premium-offchain.sql reads as a closed sale, not a server error,
 * with the migration named in the log for whoever runs the box.
 */
export const premiumTablesMissing = (error) => {
  if (error?.code !== 'ER_NO_SUCH_TABLE') return null
  console.warn('[PREMIUM_TABLES_MISSING]: apply deploy/migrations/20261118-premium-offchain.sql')
  return new PremiumError('Premium is not set up on this deployment', 503)
}

const now = () => Math.floor(Date.now() / 1000)

/** The treasury, or an error saying the sale is not set up here. */
const treasury = () => {
  const address = premiumTreasury()
  if (!address) throw new PremiumError('Premium is not set up on this deployment', 503)
  return address
}

/** A random id for a ledger row that has no transaction of its own: an admin grant or comp. */
const adminReference = () => `admin:${randomBytes(16).toString('hex')}`

/** The coin amount for a dollar price, rounded up to a millionth of a coin in the chain's own units. */
const coinAmount = (priceUsd, usdPerCoin, decimals) => {
  const micro = BigInt(Math.ceil((priceUsd / usdPerCoin) * QUOTE_PRECISION))
  const scale = 10n ** BigInt(Math.max(0, decimals - 6))
  return decimals >= 6 ? micro * scale : micro / 10n ** BigInt(6 - decimals)
}

/**
 * Adds `seconds` of premium to an account, inside the caller's transaction. Locks the account's
 * offchain row first, so two confirms for one wallet cannot both start from the same expiry.
 * @param {object} connection A connection with an open transaction.
 * @param {{account: string, seconds: number, planId: number, purchase: boolean}} term
 *   `purchase` counts the term toward purchase_count, which the supporter achievement reads.
 * @returns {Promise<number>} The new expiry, unix seconds.
 */
async function extendTerm(connection, { account, seconds, planId, purchase }) {
  await connection.execute(
    'INSERT IGNORE INTO premium_subscriptions (network_id, contract_address, account) VALUES (?, ?, ?)',
    [OFFCHAIN_NETWORK, OFFCHAIN_ADDRESS, account],
  )
  await connection.execute(
    'SELECT id FROM premium_subscriptions WHERE network_id = ? AND contract_address = ? AND account = ? FOR UPDATE',
    [OFFCHAIN_NETWORK, OFFCHAIN_ADDRESS, account],
  )

  const pin = deploymentPin(premiumDeployments())
  const [[furthest]] = await connection.execute(
    `SELECT COALESCE(MAX(expires_at), 0) AS expires_at FROM premium_subscriptions WHERE account = ? AND ${pin.sql}`,
    [account, ...pin.params],
  )

  const at = now()
  const expiresAt = Math.max(at, Number(furthest?.expires_at || 0)) + seconds
  await connection.execute(
    `UPDATE premium_subscriptions
        SET expires_at = ?,
            last_plan_id = ?,
            purchase_count = purchase_count + ?,
            first_subscribed_at = IF(first_subscribed_at = 0, ?, first_subscribed_at),
            last_subscribed_at = ?
      WHERE network_id = ? AND contract_address = ? AND account = ?`,
    [expiresAt, planId, purchase ? 1 : 0, at, at, OFFCHAIN_NETWORK, OFFCHAIN_ADDRESS, account],
  )
  return expiresAt
}

/** One ledger row in premium_purchases, the table the status panel's history reads. */
const recordPurchase = (connection, { networkId, account, payer, planId, paidWei, expiresAt, kind, reference }) =>
  connection.execute(
    `INSERT INTO premium_purchases
      (network_id, contract_address, account, payer, plan_id, token, paid_wei, expires_at, kind, tx_hash, log_index, block_number, purchased_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
    [networkId, OFFCHAIN_ADDRESS, account, payer, planId, NATIVE_TOKEN, paidWei, expiresAt, kind, reference, now()],
  )

/** Runs `work` in a transaction on its own connection. */
async function inTransaction(db, work) {
  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    const result = await work(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback().catch(() => {})
    throw error
  } finally {
    connection.release()
  }
}

/**
 * Prices a plan for a buyer on one network and opens an order for it.
 * @param {object} db
 * @param {object} body `{ buyer, recipient?, planId, chainId }`. The recipient defaults to the
 *   buyer; any other address makes the order a gift.
 * @returns {Promise<object>} What the client needs to pay: order id, treasury, amount in wei.
 */
export async function quotePremium(db, body) {
  const to = treasury()
  const buyer = normalizeAddress(body?.buyer)
  const recipient = body?.recipient ? normalizeAddress(body.recipient) : buyer
  if (!isEvmAddress(buyer)) throw new PremiumError('Connect a wallet to buy premium')
  if (!isEvmAddress(recipient)) throw new PremiumError('Enter the wallet address to gift premium to')

  const planId = Number(body?.planId)
  const plan = (await readPlans(db)).find((entry) => entry.planId === planId)
  if (!plan || !plan.enabled) throw new PremiumError('That plan is not for sale right now')

  const chain = paymentChain(body?.chainId)
  const usdPerCoin = await coinPrice(chain)
  const amountWei = coinAmount(plan.priceUsd, usdPerCoin, chain.nativeCurrency.decimals)

  const id = randomBytes(16).toString('hex')
  const createdAt = now()
  const expiresAt = createdAt + PREMIUM_QUOTE_TTL_SECONDS
  await db.execute(
    `INSERT INTO premium_orders
      (id, buyer, recipient, plan_id, duration, network_id, amount_wei, price_usd, coin_usd_price, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, buyer, recipient, plan.planId, plan.duration, chain.id, amountWei.toString(), plan.priceUsd, usdPerCoin, createdAt, expiresAt],
  )

  return {
    orderId: id,
    to,
    chainId: chain.id,
    amountWei: amountWei.toString(),
    symbol: chain.nativeCurrency.symbol,
    decimals: chain.nativeCurrency.decimals,
    planId: plan.planId,
    priceUsd: plan.priceUsd,
    recipient,
    expiresAt,
  }
}

/**
 * Checks the transfer that pays an order and adds its plan to the recipient's term.
 *
 * The quote's expiry is not enforced here. It keeps a client from paying a stale price, but by the
 * time a transfer reaches this check the money has moved, and refusing a real payment over a few
 * minutes of price drift is worse than honouring it. What is enforced: the transfer came from the
 * buyer, reached the treasury, covers the quote, and was not sent before the order existed.
 * @param {object} db
 * @param {object} body `{ orderId, txHash }`.
 * @returns {Promise<{recipient: string, gifted: boolean, expiresAt: number}>}
 */
export async function confirmPremiumOrder(db, body) {
  const to = treasury()
  if (!ORDER_ID_RE.test(String(body?.orderId)) || !isTxHash(body?.txHash)) throw new PremiumError('An order and its transaction are required')
  const txHash = body.txHash.toLowerCase()

  const [[order]] = await db.execute('SELECT * FROM premium_orders WHERE id = ?', [body.orderId])
  if (!order) throw new PremiumError('That order does not exist', 404)

  const done = (expiresAt) => ({ recipient: order.recipient, gifted: order.recipient !== order.buyer, expiresAt: Number(expiresAt) })

  if (order.tx_hash) {
    if (order.tx_hash === txHash) return done(order.term_expires_at)
    throw new PremiumError('That order is already paid by another transfer', 409)
  }

  const chain = paymentChain(order.network_id)
  const { paid, blockNumber, provider } = await readPayment(chain, txHash, order.buyer, to)
  if (paid <= 0n) throw new PremiumError('That transfer is not a payment from this wallet to Hup')
  if (paid < BigInt(order.amount_wei)) throw new PremiumError('That transfer is less than the quoted price')
  if ((await blockTime(provider, blockNumber)) < Number(order.created_at) - CLOCK_SKEW_SECONDS) {
    throw new PremiumError('That transfer was sent before this order was opened')
  }

  try {
    const expiresAt = await inTransaction(db, async (connection) => {
      await claimTreasuryReceipt(connection, chain.id, txHash, to, 'premium')
      const [marked] = await connection.execute(
        'UPDATE premium_orders SET tx_hash = ?, paid_at = ? WHERE id = ? AND tx_hash IS NULL',
        [txHash, now(), order.id],
      )
      // Lost a race with a second confirm of the same order: whichever got there first decides
      if (!marked.affectedRows) return null

      const term = await extendTerm(connection, {
        account: order.recipient,
        seconds: Number(order.duration),
        planId: Number(order.plan_id),
        purchase: true,
      })
      await recordPurchase(connection, {
        networkId: chain.id,
        account: order.recipient,
        payer: order.buyer,
        planId: Number(order.plan_id),
        paidWei: paid.toString(),
        expiresAt: term,
        kind: 'purchase',
        reference: txHash,
      })
      await connection.execute('UPDATE premium_orders SET term_expires_at = ? WHERE id = ?', [term, order.id])
      return term
    })

    if (expiresAt !== null) return done(expiresAt)

    const [[current]] = await db.execute('SELECT tx_hash, term_expires_at FROM premium_orders WHERE id = ?', [order.id])
    if (current?.tx_hash === txHash) return done(current.term_expires_at)
    throw new PremiumError('That order is already paid by another transfer', 409)
  } catch (error) {
    if (error?.code === 'ER_DUP_ENTRY') throw new PremiumError('That transfer already paid for another order', 409)
    throw error
  }
}

// --- Admin ---

/** Everything /admin/premium shows: the price list, the totals, comps and the latest orders. */
export async function readPremiumAdmin(db) {
  const at = now()
  const pin = deploymentPin(premiumDeployments())

  const [plans, counts, [orders], [[totals]], [comps]] = await Promise.all([
    readPlans(db),
    readPremiumCounts(at - 86400),
    db.query(`SELECT * FROM premium_orders ORDER BY created_at DESC LIMIT ${ADMIN_ORDER_LIMIT}`),
    db.query(
      `SELECT COUNT(*) AS paid_orders, COALESCE(SUM(price_usd), 0) AS revenue_usd,
              COALESCE(SUM(paid_at >= ?), 0) AS paid_24h
         FROM premium_orders WHERE tx_hash IS NOT NULL`,
      [at - 86400],
    ),
    db.query(
      `SELECT account, network_id FROM premium_subscriptions WHERE complimentary = 1 AND ${pin.sql} ORDER BY account`,
      pin.params,
    ),
  ])

  return {
    treasury: premiumTreasury(),
    plans,
    totals: {
      subscribers: counts.total,
      newToday: counts.recent,
      paidOrders: Number(totals?.paid_orders || 0),
      paidToday: Number(totals?.paid_24h || 0),
      revenueUsd: Number(totals?.revenue_usd || 0),
      comps: new Set(comps.map((row) => row.account)).size,
    },
    comps: comps.map((row) => ({
      account: row.account,
      // A comp set on a legacy contract can only be taken back there
      offchain: Number(row.network_id) === OFFCHAIN_NETWORK,
      networkId: Number(row.network_id),
    })),
    orders: orders.map((order) => {
      const chain = resolveChain(Number(order.network_id))
      const decimals = chain?.nativeCurrency?.decimals ?? 18
      return {
        id: order.id,
        buyer: order.buyer,
        recipient: order.recipient,
        planId: Number(order.plan_id),
        networkId: Number(order.network_id),
        network: chain?.name ?? String(order.network_id),
        symbol: chain?.nativeCurrency?.symbol ?? '',
        amount: Number(BigInt(order.amount_wei)) / 10 ** decimals,
        priceUsd: Number(order.price_usd),
        createdAt: Number(order.created_at),
        txHash: order.tx_hash,
        status: order.tx_hash ? 'paid' : 'open',
      }
    }),
  }
}

/** Sets or clears the complimentary flag on an account's offchain row, and logs who did it. */
async function setComplimentary(db, account, complimentary, moderator) {
  return inTransaction(db, async (connection) => {
    await connection.execute(
      'INSERT IGNORE INTO premium_subscriptions (network_id, contract_address, account) VALUES (?, ?, ?)',
      [OFFCHAIN_NETWORK, OFFCHAIN_ADDRESS, account],
    )
    await connection.execute(
      'UPDATE premium_subscriptions SET complimentary = ? WHERE network_id = ? AND contract_address = ? AND account = ?',
      [complimentary ? 1 : 0, OFFCHAIN_NETWORK, OFFCHAIN_ADDRESS, account],
    )
    await connection.execute(
      `INSERT INTO premium_complimentary_log
        (network_id, contract_address, account, granted, moderator, tx_hash, log_index, block_number, set_at)
        VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)`,
      [OFFCHAIN_NETWORK, OFFCHAIN_ADDRESS, account, complimentary ? 1 : 0, moderator, adminReference(), now()],
    )
    return { account, complimentary }
  })
}

/**
 * Applies one signed admin action. The route has already checked the signature and burned the nonce.
 * @param {object} db
 * @param {object} body The signed fields: `action` plus what that action needs.
 * @param {string} admin The admin wallet, recorded as the granter.
 */
export async function applyPremiumAdminAction(db, body, admin) {
  const action = String(body?.action || '')

  if (action === 'confirm') return confirmPremiumOrder(db, { orderId: body?.orderId, txHash: body?.txHash })

  if (action === 'price') {
    const planId = Number(body?.planId)
    const priceUsd = Math.round(Number(body?.priceUsd) * 100) / 100
    if (!PLAN_IDS.includes(planId)) throw new PremiumError('Unknown plan')
    if (!Number.isFinite(priceUsd) || priceUsd < PREMIUM_MIN_PRICE_USD || priceUsd > PREMIUM_MAX_PRICE_USD) {
      throw new PremiumError(`A price must be between $${PREMIUM_MIN_PRICE_USD} and $${PREMIUM_MAX_PRICE_USD}`)
    }
    const [result] = await db.execute('UPDATE premium_offchain_plans SET price_usd = ?, enabled = ? WHERE plan_id = ?', [
      priceUsd,
      body?.enabled ? 1 : 0,
      planId,
    ])
    if (!result.affectedRows) throw new PremiumError('That plan is not in the price list', 404)
    return { plans: await readPlans(db) }
  }

  const account = normalizeAddress(body?.account)
  if (!isEvmAddress(account)) throw new PremiumError('A valid wallet address is required')

  if (action === 'grant') {
    const days = Number(body?.days)
    if (!Number.isInteger(days) || days < 1 || days > PREMIUM_MAX_GRANT_DAYS) {
      throw new PremiumError(`Grant between 1 and ${PREMIUM_MAX_GRANT_DAYS} days`)
    }
    const expiresAt = await inTransaction(db, async (connection) => {
      const term = await extendTerm(connection, { account, seconds: days * 86400, planId: 0, purchase: false })
      await recordPurchase(connection, {
        networkId: OFFCHAIN_NETWORK,
        account,
        payer: admin,
        planId: 0,
        paidWei: '0',
        expiresAt: term,
        kind: 'grant',
        reference: adminReference(),
      })
      return term
    })
    return { account, expiresAt }
  }

  if (action === 'comp') return setComplimentary(db, account, Boolean(body?.complimentary), admin)

  throw new PremiumError('Unknown action')
}
