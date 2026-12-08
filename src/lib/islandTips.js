/**
 * @file lib/islandTips.js
 * @description Tips between islanders on Hup Island, the server's side. Server-only.
 *
 * A tip is a plain LYX transfer on LUKSO from one wallet (or Universal Profile) to another, sent by
 * the tipper's own wallet; Hup never holds it and takes no cut. The browser reports it once it's
 * confirmed, and `recordIslandTip` checks it onchain (lib/onchainPayment's readPayment, which reads
 * a profile's execute() too), keeps it once per transaction (island_tips), and tells the islander
 * who tipped them. Only fresh transfers count, so nobody can dress up an old payment between two
 * wallets as an island tip. Tips earn no season points: two wallets could pass LYX back and forth.
 */

import { formatEther } from 'ethers'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { LayoutError } from '@/lib/islandLayout'
import { blockTime, coinPrice, isTxHash, paymentChain, readPayment } from '@/lib/onchainPayment'

const TIP_CHAIN_ID = 42
// A transfer older than this is not reported as a tip
const MAX_AGE_SECONDS = 60 * 60

const lyx = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const short = (address) => `${address.slice(0, 6)}...${address.slice(-4)}`
const now = () => Math.floor(Date.now() / 1000)

/** A database without the tips table reads as "not set up yet", with the migration named. */
const tableMissing = (error) => {
  if (error?.code !== 'ER_NO_SUCH_TABLE') return error
  console.warn('[ISLAND_TIPS_TABLE_MISSING]: apply deploy/migrations/20261212-island-tips.sql')
  return new LayoutError('Island tips are not set up on this deployment yet', 503)
}

/** Tells the islander who tipped them. Best effort: the tip is already kept. */
async function notifyTipped(db, { from, to, amountWei, hash }) {
  const amount = `${lyx.format(Number(formatEther(amountWei)))} LYX`
  try {
    await db.execute(
      `INSERT INTO notifications (recipient_wallet_address, actor_wallet_address, action_type, entity_type, entity_id, network_id, tx_hash, title, message, action_url, data, push_status, email_status)
       VALUES (?, ?, 'island_tip_received', 'user', ?, ?, ?, 'Tip on Hup Island', ?, '/islands', ?, 'pending', 'skipped')`,
      [to, from, from, TIP_CHAIN_ID, hash, `${short(from)} tipped you ${amount} on Hup Island.`, JSON.stringify({ from, amount_wei: amountWei.toString(), network_id: TIP_CHAIN_ID, offchain: true })],
    )
  } catch (error) {
    console.warn('[ISLAND_TIP_NOTIFY]:', error.message)
  }
}

/**
 * Checks a reported tip onchain and keeps it. Safe to repeat: a transaction is kept, and its
 * islander told, once.
 * @param {Object} body `{ hash, from, to }`
 * @returns {Promise<{ amountWei: string, usd: number|null }>}
 */
export async function recordIslandTip(db, body) {
  const from = normalizeAddress(body?.from)
  const to = normalizeAddress(body?.to)
  if (!isEvmAddress(from) || !isEvmAddress(to)) throw new LayoutError('A tip needs the wallet it came from and the one it went to')
  if (from === to) throw new LayoutError('A tip goes to someone else')
  const hash = String(body?.hash ?? '').toLowerCase()
  if (!isTxHash(hash)) throw new LayoutError('Invalid transaction')

  const chain = paymentChain(TIP_CHAIN_ID)
  const { paid, blockNumber, provider } = await readPayment(chain, hash, from, to)
  if (paid <= 0n) throw new LayoutError('That transaction sent no LYX from that wallet to that islander')
  const sentAt = await blockTime(provider, blockNumber)
  if (now() - sentAt > MAX_AGE_SECONDS) throw new LayoutError('That transfer is too old to report as a tip')

  // What it was worth when reported, for the record; a missing price leaves it out
  const usd = await coinPrice(chain)
    .then((price) => Math.round(Number(formatEther(paid)) * price * 100) / 100)
    .catch(() => null)

  let inserted
  try {
    const [result] = await db.execute(
      `INSERT IGNORE INTO island_tips (network_id, tx_hash, from_address, to_address, amount_wei, usd, sent_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [TIP_CHAIN_ID, hash, from, to, paid.toString(), usd, sentAt, now()],
    )
    inserted = result.affectedRows === 1
  } catch (error) {
    throw tableMissing(error)
  }
  if (inserted) await notifyTipped(db, { from, to, amountWei: paid, hash })
  return { amountWei: paid.toString(), usd }
}
