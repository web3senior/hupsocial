/**
 * @file lib/stocks/baskets.js
 * @description Reading and changing basket rows. Server-only.
 *
 * Trades are recorded only after their receipt is read from the chain: the transaction must be
 * the owner's, it must have succeeded, and the stock must actually have moved in or out of the
 * owner's wallet. The cash ledger moves by the stablecoin that left or reached the wallet in that
 * same receipt, never by a figure the browser sent.
 */

import { decodeEventLog, erc20Abi, formatUnits, getAddress, isAddress, parseAbiItem } from 'viem'
import { basketDb } from '@/lib/stocks/schema'
import { getServerPublicClient } from '@/lib/serverPublicClient'
import { issuerFor } from '@/config/stocks'

const CADENCE_DAYS = { daily: 1, weekly: 7, monthly: 30 }
const PUBLIC_LIST_MAX = 24

const parse = (value, fallback) => {
  if (value && typeof value === 'object') return value
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

export const cadenceDays = (cadence) => CADENCE_DAYS[cadence] ?? 7

/** A row as the app uses it. */
export const serializeBasket = (row) => ({
  id: Number(row.id),
  owner: row.owner,
  issuer: row.issuer,
  chainId: Number(row.chain_id),
  name: row.name,
  brief: parse(row.brief_json, {}),
  targets: parse(row.targets_json, { weights: [], cashBps: 10_000 }),
  research: parse(row.research_json, {}),
  status: row.status,
  isPublic: Boolean(row.is_public),
  copiedFrom: row.copied_from ? Number(row.copied_from) : null,
  cashUsd: Number(row.cash_usd) || 0,
  driftBps: row.drift_bps === null ? null : Number(row.drift_bps),
  needsRebalance: Boolean(row.needs_rebalance),
  lastCheckedAt: row.last_checked_at,
  lastRebalancedAt: row.last_rebalanced_at,
  createdAt: row.created_at,
})

/** What a visitor who isn't the owner may see: the idea, not the money. */
export const publicBasket = (basket) => ({
  ...basket,
  cashUsd: undefined,
  brief: { ...basket.brief, amountUsd: undefined },
})

export const createBasket = async ({ owner, brief, name, targets, research, copiedFrom = null }) => {
  const issuer = issuerFor(brief.issuer)
  const [result] = await basketDb.query(
    `INSERT INTO stock_baskets (owner, issuer, chain_id, name, brief_json, targets_json, research_json, copied_from) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [owner, issuer.key, issuer.chainId, name.slice(0, 80), JSON.stringify(brief), JSON.stringify(targets), JSON.stringify(research), copiedFrom],
  )
  return getBasket(result.insertId)
}

export const getBasket = async (id) => {
  const [rows] = await basketDb.query('SELECT * FROM stock_baskets WHERE id = ? LIMIT 1', [Number(id) || 0])
  return rows[0] ? serializeBasket(rows[0]) : null
}

export const listOwnerBaskets = async (owner) => {
  const [rows] = await basketDb.query(`SELECT * FROM stock_baskets WHERE owner = ? AND status <> 'archived' ORDER BY status = 'active' DESC, id DESC LIMIT 50`, [owner])
  return rows.map(serializeBasket)
}

export const listPublicBaskets = async () => {
  const [rows] = await basketDb.query(`SELECT * FROM stock_baskets WHERE is_public = 1 AND status = 'active' ORDER BY updated_at DESC LIMIT ?`, [PUBLIC_LIST_MAX])
  return rows.map(serializeBasket).map(publicBasket)
}

/**
 * Makes a proposed basket the owner's live one for its issuer, funded with `amountUsd` of the
 * issuer's stablecoin. Any other live basket on that issuer is archived in the same transaction:
 * both would read the same wallet balances.
 */
export const activateBasket = async (basket, amountUsd) => {
  await basketDb.query(`UPDATE stock_baskets SET status = 'archived' WHERE owner = ? AND issuer = ? AND status = 'active' AND id <> ?`, [basket.owner, basket.issuer, basket.id])
  await basketDb.query(`UPDATE stock_baskets SET status = 'active', cash_usd = ?, next_check_at = NOW() + INTERVAL 1 DAY WHERE id = ?`, [Math.max(0, amountUsd), basket.id])
  return getBasket(basket.id)
}

export const updateBasketSettings = async (basket, { isPublic, bandBps, cadence, addCashUsd, name }) => {
  const brief = { ...basket.brief }
  if (bandBps !== undefined) brief.bandBps = bandBps
  if (cadence !== undefined) brief.cadence = cadence
  await basketDb.query(
    `UPDATE stock_baskets SET is_public = ?, brief_json = ?, cash_usd = cash_usd + ?, name = ? WHERE id = ?`,
    [isPublic === undefined ? basket.isPublic : isPublic, JSON.stringify(brief), Math.max(0, Number(addCashUsd) || 0), (name || basket.name).slice(0, 80), basket.id],
  )
  return getBasket(basket.id)
}

export const archiveBasket = async (basket) => {
  await basketDb.query(`UPDATE stock_baskets SET status = 'archived' WHERE id = ?`, [basket.id])
}

// ERC-4337 EntryPoints (v0.6, v0.7, v0.8). A smart wallet's transaction is sent by a bundler, so
// the receipt's `from` is not the owner; the EntryPoint's UserOperationEvent names the wallet.
const ENTRY_POINTS = new Set(['0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789', '0x0000000071727De22E5E9d8BAf0edAc6f37da032', '0x4337084D9E255Ff0702461CF8895CE9E3b5Ff108'])
const userOperationEvent = parseAbiItem('event UserOperationEvent(bytes32 indexed userOpHash, address indexed sender, address indexed paymaster, uint256 nonce, bool success, uint256 actualGasCost, uint256 actualGasUsed)')

const badTrade = (message, status = 400) => Object.assign(new Error(message), { status })

/** Whether the owner sent this transaction: directly (an EOA, or one upgraded by EIP-7702) or as a user operation. */
/**
 * Whether the owner's account made this transaction: sent it (an EOA), executed it as a smart account
 * relayed by someone else (EIP-7702: MetaMask smart transactions arrive from a relayer, addressed TO
 * the account, whose code acts only on the owner's signature), or ran it as an ERC-4337 user operation.
 * Callers also require the trade's own token flows, so a call that moved nothing proves nothing.
 */
export const sentBy = (receipt, owner) => {
  if (getAddress(receipt.from) === owner) return true
  if (receipt.to && getAddress(receipt.to) === owner) return true
  return receipt.logs.some((log) => {
    if (!ENTRY_POINTS.has(getAddress(log.address))) return false
    try {
      const event = decodeEventLog({ abi: [userOperationEvent], data: log.data, topics: log.topics })
      return event.args.success && getAddress(event.args.sender) === owner
    } catch {
      return false
    }
  })
}

/** A successful receipt of the owner's, read from the basket's chain. */
const ownerReceipt = async (basket, txHash) => {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash))) throw badTrade('Bad trade')
  const issuer = issuerFor(basket.issuer)
  const client = getServerPublicClient(issuer.chainId)
  if (!client) throw badTrade('Chain unavailable', 503)
  const receipt = await client.getTransactionReceipt({ hash: txHash }).catch(() => null)
  if (!receipt) throw badTrade('Transaction not found yet', 404)
  if (receipt.status !== 'success') throw badTrade('That transaction failed')
  const owner = getAddress(basket.owner)
  if (!sentBy(receipt, owner)) throw badTrade('That transaction is not yours', 403)
  return { receipt, issuer, owner }
}

/** Every Transfer of the given tokens into or out of the owner's wallet, summed per token. */
export const ownerFlows = (receipt, owner, tokens) => {
  const flows = new Map(tokens.map((token) => [token, { in: 0n, out: 0n }]))
  for (const log of receipt.logs) {
    const flow = flows.get(getAddress(log.address))
    if (!flow) continue
    let event
    try {
      event = decodeEventLog({ abi: erc20Abi, data: log.data, topics: log.topics })
    } catch {
      continue
    }
    if (event.eventName !== 'Transfer') continue
    if (getAddress(event.args.to) === owner) flow.in += event.args.value
    if (getAddress(event.args.from) === owner) flow.out += event.args.value
  }
  return flows
}

export const sideOf = (flow) => (flow.in > flow.out ? 'buy' : flow.out > flow.in ? 'sell' : null)

const cents = (value) => Math.round(Math.abs(value) * 100) / 100

/** Books trade rows and, only when at least one is new, moves the cash ledger by the receipt's net stablecoin. */
const bookTrades = async (basket, { owner, chainId, txHash, rows, cashDelta }) => {
  const [result] = await basketDb.query(
    `INSERT IGNORE INTO stock_basket_trades (basket_id, owner, chain_id, tx_hash, side, token, usd) VALUES ${rows.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
    rows.flatMap((row) => [basket.id, owner, chainId, txHash.toLowerCase(), row.side, row.token, row.usd]),
  )
  // A receipt booked twice (a retry, a second tab) moves the ledger once
  if (result.affectedRows > 0) {
    await basketDb.query(
      `UPDATE stock_baskets SET cash_usd = GREATEST(0, cash_usd + ?), last_rebalanced_at = NOW(), needs_rebalance = 0 WHERE id = ?`,
      [Math.round(cashDelta * 100) / 100, basket.id],
    )
  }
}

/**
 * Verifies a swap's receipt and books it against the basket.
 * @returns {Promise<{side: string, token: string, usd: number, cashDelta: number}>}
 */
export const recordTrade = async (basket, { txHash, token }) => {
  if (!isAddress(token ?? '')) throw badTrade('Bad trade')
  const stockAddress = getAddress(token)
  if (!basket.targets.weights.some((weight) => weight.address === stockAddress)) throw badTrade('That token is not in this basket')

  const { receipt, issuer, owner } = await ownerReceipt(basket, txHash)
  const cashAddress = getAddress(issuer.cash.address)
  const flows = ownerFlows(receipt, owner, [stockAddress, cashAddress])
  const side = sideOf(flows.get(stockAddress))
  if (!side) throw badTrade('No stock moved in that transaction')
  const cash = flows.get(cashAddress)
  const cashDelta = Number(formatUnits(cash.in, issuer.cash.decimals)) - Number(formatUnits(cash.out, issuer.cash.decimals))
  const usd = cents(cashDelta)

  await bookTrades(basket, { owner, chainId: issuer.chainId, txHash, rows: [{ side, token: stockAddress, usd }], cashDelta })
  return { side, token: stockAddress, usd, cashDelta }
}

const BATCH_MAX_LEGS = 16

/**
 * Books one transaction that carried several swaps (a one-signature rebalance). Which stocks were
 * bought or sold, and the cash ledger's move, come from the receipt alone. The receipt can't say
 * how the stablecoin split between legs, so each leg's dollar figure divides the receipt's real
 * outflow (buys) or inflow (sells) in proportion to the quotes the browser sent: the parts always
 * add up to what moved onchain.
 * @returns {Promise<{side: string, token: string, usd: number}[]>}
 */
export const recordBatch = async (basket, { txHash, legs }) => {
  if (!Array.isArray(legs) || !legs.length || legs.length > BATCH_MAX_LEGS) throw badTrade('Bad trade')
  const inBasket = new Set(basket.targets.weights.map((weight) => weight.address))
  const quoted = new Map()
  for (const leg of legs) {
    if (!isAddress(leg?.token ?? '')) throw badTrade('Bad trade')
    const token = getAddress(leg.token)
    if (!inBasket.has(token)) throw badTrade('That token is not in this basket')
    quoted.set(token, Math.max(0, Number(leg.usd) || 0))
  }

  const { receipt, issuer, owner } = await ownerReceipt(basket, txHash)
  const cashAddress = getAddress(issuer.cash.address)
  const flows = ownerFlows(receipt, owner, [...quoted.keys(), cashAddress])
  const moved = [...quoted.keys()].map((token) => ({ token, side: sideOf(flows.get(token)), quote: quoted.get(token) })).filter((leg) => leg.side)
  if (!moved.length) throw badTrade('No stock moved in that transaction')

  const cash = flows.get(cashAddress)
  const cashIn = Number(formatUnits(cash.in, issuer.cash.decimals))
  const cashOut = Number(formatUnits(cash.out, issuer.cash.decimals))
  const share = (leg) => {
    const same = moved.filter((other) => other.side === leg.side)
    const total = same.reduce((sum, other) => sum + other.quote, 0)
    const pot = leg.side === 'buy' ? cashOut : cashIn
    return cents(total > 0 ? (pot * leg.quote) / total : pot / same.length)
  }
  const rows = moved.map((leg) => ({ side: leg.side, token: leg.token, usd: share(leg) }))

  await bookTrades(basket, { owner, chainId: issuer.chainId, txHash, rows, cashDelta: cashIn - cashOut })
  return rows
}

export const listTrades = async (basketId) => {
  const [rows] = await basketDb.query('SELECT tx_hash, side, token, usd, created_at FROM stock_basket_trades WHERE basket_id = ? ORDER BY id DESC LIMIT 50', [basketId])
  return rows.map((row) => ({ txHash: row.tx_hash, side: row.side, token: row.token, usd: Number(row.usd), createdAt: row.created_at }))
}

/** Live baskets whose next drift check is due. */
export const listDueBaskets = async (limit) => {
  const [rows] = await basketDb.query(`SELECT * FROM stock_baskets WHERE status = 'active' AND (next_check_at IS NULL OR next_check_at <= NOW()) ORDER BY next_check_at LIMIT ?`, [limit])
  return rows.map(serializeBasket)
}

/** Books a drift check's result and schedules the next one, a cadence period on. */
export const saveDriftCheck = async (basket, { driftBps, needsRebalance }) => {
  const days = cadenceDays(basket.brief.cadence)
  await basketDb.query(
    `UPDATE stock_baskets SET drift_bps = ?, needs_rebalance = ?, last_checked_at = NOW(), next_check_at = NOW() + INTERVAL ? DAY WHERE id = ?`,
    [Math.min(driftBps, 4_294_967_295), needsRebalance ? 1 : 0, days, basket.id],
  )
}
