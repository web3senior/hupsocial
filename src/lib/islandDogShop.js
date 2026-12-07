/**
 * @file lib/islandDogShop.js
 * @description Coco's food bowl, the site's side. Server-only.
 *
 * Her AI chats cost a little each, paid from a credit she keeps in her bowl (island_dog_bowl; the
 * presence server's islandDog.mjs spends it). Treat packs fill it: they're sold through the island
 * shop like dig packs, and lib/islandShop calls fillBowl as it grants one. Each feeding is kept once
 * per transfer (island_dog_feeds), for the "Fed by" boards on her card. Where treat pack payments
 * go is set in the admin (readPayee/setPayee); unset, they go to the island treasury like any sale.
 */

import { DOG_BOWL_FULL_USD, dogBowlLevel } from '@/components/island/dogWorld'
import { isEvmAddress, normalizeAddress } from '@/lib/address'
import { LayoutError } from '@/lib/islandLayout'

const MICRO = 1_000_000
// A chat's cost until enough have been paid to know the real average
const DEFAULT_CHAT_MICRO = 200
const BOARD_SIZE = 5

const now = () => Math.floor(Date.now() / 1000)

/**
 * Puts a feeding in her bowl: the credit, the treats it gave the buyer and the row the boards
 * read. Inside the caller's transaction (`db` may be a connection). A transfer already counted
 * throws ER_DUP_ENTRY on the feeds row, before anything else is written.
 */
export async function fillBowl(db, { wallet, kind, usd, treats = 0, networkId, txHash }) {
  const at = now()
  await db.execute('INSERT INTO island_dog_feeds (wallet_address, kind, usd, treats, network_id, tx_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [wallet, kind, usd, treats, networkId, txHash, at])
  await db.execute('UPDATE island_dog_bowl SET credit_micro = credit_micro + ?, updated_at = ? WHERE id = 1', [Math.round(usd * MICRO), at])
  if (treats) {
    await db.execute(
      `INSERT INTO island_dog_friends (wallet_address, bonus_treats, first_seen, last_seen) VALUES (?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE bonus_treats = bonus_treats + VALUES(bonus_treats)`,
      [wallet, treats, at, at],
    )
  }
}

/** What's in her bowl: dollars, how full it looks, and about how many chats that buys. */
export async function readBowl(db) {
  const [[row]] = await db.execute('SELECT credit_micro, spent_micro, chats FROM island_dog_bowl WHERE id = 1')
  const credit = Math.max(0, Number(row?.credit_micro ?? 0))
  const perChat = row?.chats >= 20 ? Math.max(1, Number(row.spent_micro) / Number(row.chats)) : DEFAULT_CHAT_MICRO
  return { usd: credit / MICRO, level: dogBowlLevel(credit / MICRO), fullUsd: DOG_BOWL_FULL_USD, chatsLeft: Math.floor(credit / perChat) }
}

/** Monday 00:00 UTC of this week, in unix seconds: when the weekly board starts again. */
const weekStart = () => {
  const date = new Date()
  const day = (date.getUTCDay() + 6) % 7
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day) / 1000)
}

const board = async (db, since) => {
  const [rows] = await db.execute(
    `SELECT wallet_address, SUM(usd) AS usd FROM island_dog_feeds WHERE created_at >= ? GROUP BY wallet_address ORDER BY usd DESC, MIN(created_at) ASC LIMIT ${BOARD_SIZE}`,
    [since],
  )
  return rows.map((row) => ({ wallet: row.wallet_address, usd: Math.round(Number(row.usd) * 100) / 100 }))
}

/** Her bowl, and this week's and all-time top feeders: what her card shows. */
export async function readDogShop(db) {
  const [bowl, week, ever] = await Promise.all([readBowl(db), board(db, weekStart()), board(db, 0)])
  return { bowl, week, ever }
}

// --- Admin ---

/** Where treat pack payments go, as the admin set it in its Coco card; null means the island treasury. */
export async function readPayee(db) {
  const [[row]] = await db.execute('SELECT payee_address FROM island_dog_bowl WHERE id = 1')
  const address = normalizeAddress(row?.payee_address || '')
  return isEvmAddress(address) ? address : null
}

/** Sets where treat pack payments go; an empty address sends them back to the island treasury. */
export async function setPayee(db, address) {
  const raw = String(address ?? '').trim()
  const payee = raw ? normalizeAddress(raw) : null
  if (raw && !isEvmAddress(payee)) throw new LayoutError('Enter a valid address (0x…)')
  await db.execute('UPDATE island_dog_bowl SET payee_address = ?, updated_at = ? WHERE id = 1', [payee, now()])
  return payee
}

// What the admin writes for her to know, at most (server/islandDog.mjs reads the same much)
export const DOG_KNOWLEDGE_MAX = 2000

/** Sets what she knows: the admin's notes, added to her AI prompt within half a minute. */
export async function setKnowledge(db, text) {
  const knowledge = String(text ?? '').replace(/\r\n?/g, '\n').trim()
  if (knowledge.length > DOG_KNOWLEDGE_MAX) throw new LayoutError(`Keep it under ${DOG_KNOWLEDGE_MAX} characters`)
  await db.execute('UPDATE island_dog_bowl SET knowledge = ?, updated_at = ? WHERE id = 1', [knowledge || null, now()])
  return knowledge
}

/** What the admin sees: her bowl, where packs pay, what she knows, and what's been sold. */
export async function readDogAdmin(db) {
  const [[bowl, payee], [[sold]]] = await Promise.all([Promise.all([readBowl(db), readPayee(db)]), db.execute('SELECT COUNT(*) AS packs, COALESCE(SUM(usd), 0) AS usd, COUNT(DISTINCT wallet_address) AS feeders FROM island_dog_feeds')])
  const [[spent]] = await db.execute('SELECT spent_micro, chats, knowledge FROM island_dog_bowl WHERE id = 1')
  return {
    bowl,
    payee,
    knowledge: spent?.knowledge ?? '',
    knowledgeMax: DOG_KNOWLEDGE_MAX,
    sold: { packs: Number(sold.packs), usd: Math.round(Number(sold.usd) * 100) / 100, feeders: Number(sold.feeders) },
    spent: { usd: Number(spent?.spent_micro ?? 0) / MICRO, chats: Number(spent?.chats ?? 0) },
  }
}
