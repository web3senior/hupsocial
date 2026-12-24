import { randomBytes } from 'node:crypto'
import pool from '@/lib/db'
import { hasColumn, hasTable } from '@/lib/schema'
import { blockTime, claimTreasuryReceipt, coinPrice, isTxHash, PaymentError, readPayment } from '@/lib/onchainPayment'
import { patronCents } from '@/lib/patrons'
import { ROLES } from '@/lib/roles'
import { readRoles } from '@/lib/rolesServer'

export const fundingReady = async () => (await hasColumn('patron_contributions', 'quote_id')) && hasTable('treasury_receipts')

export async function readGoal(db = pool) {
  const [[row]] = await db.execute('SELECT goal_cents FROM patron_funding WHERE id = 1')
  return Number(row?.goal_cents ?? 0)
}

export const updatesReady = async () => (await hasColumn('patron_funding', 'purpose')) && hasTable('patron_updates')

const UPDATES_SHOWN = 5

/** What the goal pays for and the latest funding updates; empty until the migration has run. */
export async function readUpdates(db = pool) {
  if (!(await updatesReady())) return { updatesReady: false, purpose: '', updates: [] }
  const [[row]] = await db.execute('SELECT purpose FROM patron_funding WHERE id = 1')
  const [updates] = await db.execute(
    `SELECT id, body, created_at FROM patron_updates ORDER BY created_at DESC, id DESC LIMIT ${UPDATES_SHOWN}`,
  )
  return {
    updatesReady: true,
    purpose: row?.purpose ?? '',
    updates: updates.map((update) => ({ id: Number(update.id), body: update.body, createdAt: Number(update.created_at) })),
  }
}

export async function savePurpose(purpose, db = pool) {
  await db.execute(
    'INSERT INTO patron_funding (id, purpose) VALUES (1, ?) ON DUPLICATE KEY UPDATE purpose = VALUES(purpose)',
    [purpose],
  )
}

export async function addUpdate(body, db = pool) {
  await db.execute('INSERT INTO patron_updates (body, created_at) VALUES (?, ?)', [body, Math.floor(Date.now() / 1000)])
}

export async function removeUpdate(id, db = pool) {
  await db.execute('DELETE FROM patron_updates WHERE id = ?', [id])
}

// Never pass private wallet receipts to a client component, even as hidden rows.
export async function readFunding(db = pool) {
  const [[totals]] = await db.execute(
    `SELECT SUM(usd_cents) AS raised,
            (SELECT COUNT(*) FROM (
               SELECT wallet FROM patron_contributions WHERE usd_cents IS NOT NULL
               UNION SELECT wallet_address FROM user_roles WHERE role = 'patron'
             ) AS supporters) AS supporters
       FROM patron_contributions WHERE usd_cents IS NOT NULL`,
  )
  const [publicTotals] = await db.execute(
    `SELECT c.wallet, c.network_id, SUM(c.usd_cents) AS amount FROM patron_contributions c
       JOIN patron_visibility v ON v.wallet = c.wallet AND v.is_public = 1
      WHERE c.usd_cents IS NOT NULL GROUP BY c.wallet, c.network_id ORDER BY MAX(c.paid_at) DESC, c.wallet`,
  )
  // Wallets stay in the order of their latest payment; each one lists its networks largest first.
  const gifts = new Map()
  for (const row of publicTotals) {
    const gift = gifts.get(row.wallet) ?? { cents: 0, networks: [] }
    gift.cents += Number(row.amount)
    gift.networks.push({ id: Number(row.network_id), cents: Number(row.amount) })
    gifts.set(row.wallet, gift)
  }
  for (const { networks } of gifts.values()) networks.sort((a, b) => b.cents - a.cents)
  const [recent] = await db.execute(
    `SELECT c.wallet, c.usd_cents, c.tx_hash, c.network_id, c.paid_at FROM patron_contributions c
       JOIN patron_visibility v ON v.wallet = c.wallet AND v.is_public = 1
      WHERE c.usd_cents IS NOT NULL ORDER BY c.paid_at DESC, c.tx_hash DESC LIMIT 5`,
  )
  return {
    goal: await readGoal(db),
    raised: Number(totals.raised ?? 0),
    supporters: Number(totals.supporters),
    gifts,
    recent,
  }
}

export async function quoteContribution(chain, payer, treasury, usd, db = pool) {
  const cents = patronCents(usd)
  if (!cents) throw new PaymentError(400, 'Enter a positive USD amount with up to two decimal places.')
  const price = await coinPrice(chain)
  const scaledPrice = BigInt(Math.round(price * 1e12))
  if (scaledPrice <= 0n) throw new PaymentError(503, 'Price unavailable.')
  const numerator = BigInt(cents) * 10n ** BigInt(chain.nativeCurrency.decimals) * 10000000000n
  const value = String((numerator + scaledPrice - 1n) / scaledPrice)
  const quoteId = randomBytes(16).toString('hex')
  const created = Math.floor(Date.now() / 1000)
  await db.execute(
    `INSERT INTO patron_quotes (id, wallet, network_id, treasury, amount_wei, usd_cents, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [quoteId, payer, chain.id, treasury, value, cents, created],
  )
  // Retain quotes long enough to retry confirmations if a wallet was closed after sending.
  await db.execute('DELETE FROM patron_quotes WHERE created_at < ? LIMIT 100', [created - 90 * 86400])
  return { quoteId, treasury, value, expires: (created + 120) * 1000 }
}

/**
 * Credits a treasury transfer to a profile, whichever wallet sent it. A transfer already in the
 * ledger moves to the new profile, and a value the donor confirmed in a quote never changes.
 */
export async function creditContribution(chain, wallet, treasury, { txHash, cents, show }, db = pool) {
  const hash = txHash.toLowerCase()
  const find = 'SELECT wallet, usd_cents, quote_id FROM patron_contributions WHERE network_id = ? AND tx_hash = ?'
  const [[known]] = await db.execute(find, [chain.id, hash])
  if (!cents && known?.usd_cents == null) throw new PaymentError(400, 'Enter what this transfer was worth in USD when it was sent.')

  let payment = null
  if (!known) {
    const { paid, blockNumber, provider } = await readPayment(chain, hash, null, treasury)
    if (paid <= 0n) {
      throw new PaymentError(400, `This transaction sent no ${chain.nativeCurrency.symbol} to the Patrons treasury.`)
    }
    payment = { paid, time: await blockTime(provider, blockNumber) }
  }

  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    if (payment) {
      await claimTreasuryReceipt(connection, chain.id, hash, treasury, 'patrons')
      await connection.execute(
        `INSERT INTO patron_contributions (network_id, tx_hash, wallet, treasury, amount_wei, paid_at, usd_cents)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [chain.id, hash, wallet, treasury, String(payment.paid), payment.time, cents],
      )
    } else {
      await connection.execute(
        `UPDATE patron_contributions SET wallet = ?, usd_cents = IF(quote_id IS NULL, COALESCE(?, usd_cents), usd_cents)
          WHERE network_id = ? AND tx_hash = ?`,
        [wallet, cents || null, chain.id, hash],
      )
    }
    // IGNORE keeps the choice of a donor who already signed to hide their amounts.
    if (show) await connection.execute('INSERT IGNORE INTO patron_visibility (wallet, is_public) VALUES (?, 1)', [wallet])
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    if (error.code === 'ER_DUP_ENTRY') throw new PaymentError(409, 'This transfer was just recorded. Save again to move it.')
    throw error
  } finally {
    connection.release()
  }

  const [[row]] = await db.execute(find, [chain.id, hash])
  const [[total]] = await db.execute('SELECT SUM(usd_cents) AS cents FROM patron_contributions WHERE wallet = ?', [wallet])
  const [[visibility]] = await db.execute('SELECT is_public FROM patron_visibility WHERE wallet = ?', [wallet])
  return {
    wallet,
    cents: Number(row.usd_cents),
    total: Number(total.cents),
    visible: Boolean(visibility?.is_public),
    listed: (await readRoles(wallet)).some((role) => ROLES[role].color === 'gold'),
  }
}

export async function confirmContribution(chain, payer, treasury, { txHash, quoteId }, db = pool) {
  if (typeof txHash !== 'string' || !isTxHash(txHash) || typeof quoteId !== 'string' || !/^[a-f0-9]{32}$/.test(quoteId)) {
    throw new PaymentError(400, 'Invalid receipt or quote.')
  }
  const hash = txHash.toLowerCase()
  const [[quote]] = await db.execute(
    'SELECT * FROM patron_quotes WHERE id = ? AND wallet = ? AND network_id = ? AND treasury = ?',
    [quoteId, payer, chain.id, treasury],
  )
  if (!quote) throw new PaymentError(400, 'No matching contribution quote.')
  const { paid, blockNumber, provider } = await readPayment(chain, hash, payer, treasury)
  if (paid <= 0n || paid !== BigInt(quote.amount_wei)) throw new PaymentError(400, 'This transfer does not match the quote.')
  const time = await blockTime(provider, blockNumber)
  // Check mining time, not the time the browser retries. Allow clock skew and wallet confirmation delays.
  if (time < Number(quote.created_at) - 60 || time > Number(quote.created_at) + 3600) {
    throw new PaymentError(400, 'The transfer falls outside the quote window. Keep your receipt for review.')
  }

  const connection = await db.getConnection()
  try {
    await connection.beginTransaction()
    await claimTreasuryReceipt(connection, chain.id, hash, treasury, 'patrons')
    await connection.execute(
      `INSERT INTO patron_contributions (network_id, tx_hash, wallet, treasury, amount_wei, paid_at, usd_cents, quote_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [chain.id, hash, payer, treasury, String(paid), time, quote.usd_cents, quoteId],
    )
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    if (error.code !== 'ER_DUP_ENTRY') throw error
    const [[existing]] = await connection.execute(
      'SELECT quote_id FROM patron_contributions WHERE network_id = ? AND tx_hash = ?',
      [chain.id, hash],
    )
    if (existing?.quote_id !== quoteId) throw new PaymentError(409, 'Quote or receipt already used.')
  } finally {
    connection.release()
  }
  return { confirmed: true, cents: Number(quote.usd_cents) }
}
