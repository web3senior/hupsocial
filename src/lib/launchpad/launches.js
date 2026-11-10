/**
 * @file lib/launchpad/launches.js
 * @description Reads and writes of the coin tables (lib/launchpad/schema.js). Rows only ever arrive
 * here from lib/launchpad/verify.js, so callers pass checked values and nothing else.
 */

import { launchpadDb as pool } from '@/lib/launchpad/schema'
import { tickerKey } from '@/lib/launchpad/protocol'
import { marketCapUsd } from '@/lib/launchpad/metrics'
import { pairUsdPrices } from '@/lib/launchpad/pairPrices'
import { zeroAddress } from 'viem'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'

const chainKeyById = (chainId) => Object.values(LAUNCH_CHAINS).find((item) => item.chain.id === Number(chainId))?.key ?? null

const toLaunch = (row, chains = []) => ({
  token: row.token,
  name: row.name,
  symbol: row.symbol,
  creator: row.creator,
  factory: row.factory,
  cell: row.cell,
  ccipPool: row.ccip_pool,
  params: typeof row.params_json === 'string' ? JSON.parse(row.params_json) : row.params_json,
  openingValueWei: row.opening_value_wei,
  description: row.description,
  imageUrl: row.image_url,
  createdAt: row.created_at,
  tradeCount: Number(row.trade_count || 0),
  volume24hWei: String(row.volume_24h || '0'),
  traders24h: Number(row.traders_24h || 0),
  activeHours24h: Number(row.active_hours || 0),
  holderCount: row.holder_count == null ? null : Number(row.holder_count),
  lastPriceWei: row.last_price_wei || null,
  lastTradedAt: row.last_traded_at || null,
  chains: chains.map((chain) => ({
    chainId: chain.chain_id,
    chainKey: chain.chain_key,
    shareBps: chain.share_bps,
    localSupply: chain.local_supply,
    status: chain.status,
    positionTokenId: chain.position_token_id,
    launchedAt: chain.launched_at,
  })),
})

const LAUNCH_SELECT = `
  SELECT l.*,
    (SELECT COUNT(*) FROM launchpad_trades t WHERE t.token = l.token) AS trade_count,
    (SELECT COALESCE(SUM(CAST(t.eth_wei AS DECIMAL(65,0))), 0) FROM launchpad_trades t WHERE t.token = l.token AND t.traded_at >= NOW() - INTERVAL 24 HOUR) AS volume_24h,
    (SELECT COUNT(DISTINCT t.trader) FROM launchpad_trades t WHERE t.token = l.token AND t.traded_at >= NOW() - INTERVAL 24 HOUR) AS traders_24h,
    (SELECT COUNT(DISTINCT DATE_FORMAT(t.traded_at, '%Y-%m-%d %H')) FROM launchpad_trades t WHERE t.token = l.token AND t.traded_at >= NOW() - INTERVAL 24 HOUR) AS active_hours,
    (SELECT IF(COUNT(*) = 0, NULL, (SELECT COUNT(DISTINCT h.holder) FROM launchpad_holder_balances h WHERE h.token = l.token AND h.balance > 0 AND h.holder NOT IN (l.factory, l.cell, l.ccip_pool, '0x0000000000000000000000000000000000000000'))) FROM launchpad_holder_sync hs WHERE hs.token = l.token) AS holder_count,
    (SELECT t.price_wei FROM launchpad_trades t WHERE t.token = l.token ORDER BY t.traded_at DESC, t.id DESC LIMIT 1) AS last_price_wei,
    (SELECT MAX(t.traded_at) FROM launchpad_trades t WHERE t.token = l.token) AS last_traded_at
  FROM launchpad_launches l`

async function chainsFor(tokens) {
  if (!tokens.length) return {}
  const [rows] = await pool.query('SELECT * FROM launchpad_launch_chains WHERE token IN (?) ORDER BY chain_id', [tokens])
  return rows.reduce((map, row) => ((map[row.token] ||= []).push(row), map), {})
}

// The home page's tabs. Top and active fall back to newest, so coins with no trades still order.
export const LAUNCH_SORTS = {
  new: 'l.created_at DESC',
  top: 'trade_count DESC, l.created_at DESC',
  // MySQL sorts NULL lowest, so DESC already puts never-traded coins last
  active: '(LOG10(1 + volume_24h / 1000000000000000000) * LEAST(traders_24h, 100) * active_hours) DESC, traders_24h DESC, l.created_at DESC',
}

// The cards' graph: hourly closes over the last week, plus the last price before it as the start
const SPARK_DAYS = 7
const SPARK_BUCKET = 3600

/** Wei price of the latest trade in a group: timestamp and id zero-padded so MAX picks it. */
const LATEST_PRICE = "SUBSTRING_INDEX(MAX(CONCAT(LPAD(UNIX_TIMESTAMP(traded_at), 12, '0'), LPAD(id, 20, '0'), ':', price_wei)), ':', -1)"

async function sparklinesFor(tokens) {
  if (!tokens.length) return {}
  const [[closes], [before]] = await Promise.all([
    pool.query(
      `SELECT token, FLOOR(UNIX_TIMESTAMP(traded_at) / ${SPARK_BUCKET}) * ${SPARK_BUCKET} AS at, ${LATEST_PRICE} AS price
       FROM launchpad_trades WHERE token IN (?) AND traded_at >= NOW() - INTERVAL ${SPARK_DAYS} DAY
       GROUP BY token, at ORDER BY token, at`,
      [tokens],
    ),
    pool.query(
      `SELECT token, ${LATEST_PRICE} AS price FROM launchpad_trades
       WHERE token IN (?) AND traded_at < NOW() - INTERVAL ${SPARK_DAYS} DAY GROUP BY token`,
      [tokens],
    ),
  ])
  const map = Object.fromEntries(tokens.map((token) => [token, { beforeWei: null, closes: [] }]))
  for (const row of before) map[row.token].beforeWei = row.price
  for (const row of closes) map[row.token].closes.push({ at: Number(row.at), priceWei: row.price })
  return map
}

/** `chain` is a LAUNCH_CHAINS key: only coins already launched there. */
export async function listLaunches({ limit = 24, creator, sort = 'new', chain, followingUserId, offset = 0 } = {}) {
  const clauses = []
  const args = []
  if (followingUserId) {
    clauses.push('EXISTS (SELECT 1 FROM launchpad_follows f WHERE f.token = l.token AND f.user_id = ? AND f.active = 1)')
    args.push(followingUserId)
  }
  if (creator) {
    clauses.push('l.creator = ?')
    args.push(creator)
  }
  if (chain) {
    clauses.push("EXISTS (SELECT 1 FROM launchpad_launch_chains c WHERE c.token = l.token AND c.chain_key = ? AND c.status = 'launched')")
    args.push(chain)
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  const order = LAUNCH_SORTS[sort] ?? LAUNCH_SORTS.new
  const [rows] = await pool.query(`${LAUNCH_SELECT} ${where} ORDER BY ${order}, l.token ASC LIMIT ? OFFSET ?`, [...args, limit, offset])
  const tokens = rows.map((row) => row.token)
  const [chains, sparklines] = await Promise.all([chainsFor(tokens), sparklinesFor(tokens)])
  return rows.map((row) => ({ ...toLaunch(row, chains[row.token]), sparkline: sparklines[row.token] }))
}

/**
 * The artwork of whichever of these addresses are launchpad coins, keyed by lowercase address. A
 * coin has one address on every chain, so the chain plays no part.
 */
export async function launchImages(addresses) {
  const wanted = [...new Set(addresses.filter(Boolean).map((address) => String(address).toLowerCase()))]
  if (wanted.length === 0) return new Map()
  const [rows] = await pool.query(
    `SELECT token, image_url FROM launchpad_launches WHERE image_url IS NOT NULL AND LOWER(token) IN (${wanted.map(() => '?').join(', ')})`,
    wanted,
  )
  return new Map(rows.map((row) => [String(row.token).toLowerCase(), row.image_url]))
}

// A wallet's coins are probed onchain one by one, so the list is bounded
const WALLET_COINS_MAX = 60

/**
 * The launchpad coins a wallet holds or has traded, per chain: where to look, not how much. Holder
 * rows are replayed from Transfer events and can lag a fresh buy, and trades are indexed within
 * seconds but miss coins that were sent or bridged in, so both are asked. The caller reads the
 * balance onchain, which is the only figure shown.
 * @returns {Promise<{token: string, chainId: number, name: string, symbol: string, imageUrl: string|null}[]>}
 */
export async function walletCoins(address) {
  const [rows] = await pool.query(
    `SELECT l.token, l.name, l.symbol, l.image_url, held.chain_id
     FROM (
       SELECT token, chain_id FROM launchpad_holder_balances WHERE holder = ? AND balance > 0
       UNION
       SELECT token, chain_id FROM launchpad_trades WHERE trader = ?
     ) held JOIN launchpad_launches l ON l.token = held.token
     ORDER BY l.created_at DESC, held.chain_id LIMIT ${WALLET_COINS_MAX}`,
    [address, address],
  )
  return rows.map((row) => ({ token: row.token, chainId: Number(row.chain_id), name: row.name, symbol: row.symbol, imageUrl: row.image_url }))
}

/** Trending uses actual hourly volume and distinct traders, never the size of a price jump. */
export async function listTrendingLaunches({ limit = 12 } = {}) {
  const [rows] = await pool.query(
    `SELECT l.token, l.name, l.symbol, l.image_url, a.volume, a.traders
     FROM launchpad_launches l JOIN (
       SELECT token, SUM(CAST(eth_wei AS DECIMAL(65,0))) AS volume, COUNT(DISTINCT trader) AS traders
       FROM launchpad_trades WHERE traded_at >= NOW() - INTERVAL 1 HOUR GROUP BY token
     ) a ON a.token = l.token
     ORDER BY LOG10(1 + a.volume / 1e18) * LOG10(1 + a.traders) DESC, a.volume DESC, l.token ASC LIMIT ?`,
    [limit],
  )
  if (!rows.length) return []
  const [markets] = await pool.query(
    `SELECT t.token, t.chain_id, SUM(CAST(t.eth_wei AS DECIMAL(65,0))) AS volume,
       ${LATEST_PRICE} AS latest_price,
       COALESCE(
         (SELECT p.price_wei FROM launchpad_trades p WHERE p.token = t.token AND p.chain_id = t.chain_id
          AND p.traded_at < NOW() - INTERVAL 1 HOUR ORDER BY p.traded_at DESC, p.id DESC LIMIT 1),
         SUBSTRING_INDEX(MIN(CONCAT(LPAD(UNIX_TIMESTAMP(t.traded_at), 12, '0'), LPAD(t.id, 20, '0'), ':', t.price_wei)), ':', -1)
       ) AS opening_price
     FROM launchpad_trades t WHERE t.token IN (?) AND t.traded_at >= NOW() - INTERVAL 1 HOUR
     GROUP BY t.token, t.chain_id ORDER BY volume DESC, t.chain_id ASC`,
    [rows.map((row) => row.token)],
  )
  return rows.map((row) => {
    // Each chain has its own price; use the busiest market rather than mixing incompatible closes.
    const market = markets.find((entry) => entry.token === row.token)
    const opening = BigInt(market?.opening_price ?? 0)
    const latest = BigInt(market?.latest_price ?? 0)
    return {
      token: row.token, name: row.name, symbol: row.symbol, imageUrl: row.image_url,
      volumeWei: String(row.volume), traders: Number(row.traders),
      change: opening > 0n ? Number(((latest - opening) * 10_000n) / opening) / 100 : null,
      chainKey: market ? chainKeyById(market.chain_id) : null,
    }
  })
}

export async function getLaunch(token) {
  const [rows] = await pool.query(`${LAUNCH_SELECT} WHERE l.token = ? LIMIT 1`, [token])
  if (!rows.length) return null
  const chains = await chainsFor([rows[0].token])
  return toLaunch(rows[0], chains[rows[0].token])
}

export async function saveLaunch({ launch, chains }, { description = null, imageUrl = null } = {}) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    await connection.query(
      `INSERT INTO launchpad_launches (token, name, symbol, symbol_key, creator, factory, cell, ccip_pool, params_json, opening_value_wei, description, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE description = COALESCE(VALUES(description), description), image_url = COALESCE(VALUES(image_url), image_url)`,
      [
        launch.token,
        launch.name,
        launch.symbol,
        tickerKey(launch.symbol),
        launch.creator,
        launch.factory,
        launch.cell,
        launch.ccipPool,
        JSON.stringify(launch.params, (_, value) => (typeof value === 'bigint' ? value.toString() : value)),
        launch.openingValueWei,
        description,
        imageUrl,
      ],
    )
    for (const chain of chains) {
      await connection.query(
        `INSERT INTO launchpad_launch_chains (token, chain_id, chain_key, share_bps, local_supply, status, position_token_id, launched_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           position_token_id = COALESCE(VALUES(position_token_id), position_token_id),
           launched_at = COALESCE(VALUES(launched_at), launched_at),
           status = IF(status = 'launched', status, VALUES(status))`,
        [launch.token, chain.chainId, chain.chainKey, chain.shareBps, chain.localSupply, chain.status, chain.positionTokenId, chain.launchedAt],
      )
    }
    await connection.commit()
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

/** Promotes an existing chain only after its factory record has been verified. */
export async function markChainLaunched(token, chainId, record) {
  await pool.query(
    `UPDATE launchpad_launch_chains SET status = 'launched', position_token_id = ?, launched_at = ?
     WHERE token = ? AND chain_id = ? AND status = 'waiting'`,
    [record.positionTokenId.toString(), new Date(Number(record.createdAt) * 1000), token, chainId],
  )
}

export async function saveTrades(trades) {
  for (const trade of trades) {
    await pool.query(
      `INSERT IGNORE INTO launchpad_trades (token, chain_id, tx_hash, log_index, trader, side, eth_wei, token_wei, price_wei, quote_amount, block_number, traded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        trade.token,
        trade.chainId,
        trade.txHash,
        trade.logIndex,
        trade.trader,
        trade.side,
        trade.ethWei,
        trade.tokenWei,
        trade.priceWei,
        trade.quoteAmount ?? null,
        trade.blockNumber,
        trade.tradedAt,
      ],
    )
  }
}

/** Every trade of one coin, oldest first and trimmed to what the chart and the About card need. */
export async function listChartTrades(token, limit = 10_000) {
  const [rows] = await pool.query(
    'SELECT chain_id, trader, side, eth_wei, token_wei, price_wei, UNIX_TIMESTAMP(traded_at) AS at FROM launchpad_trades WHERE token = ? ORDER BY traded_at ASC, id ASC LIMIT ?',
    [token, limit],
  )
  return rows.map((row) => ({ chainKey: chainKeyById(row.chain_id), trader: row.trader, side: row.side, ethWei: row.eth_wei, tokenWei: row.token_wei, priceWei: row.price_wei, at: Number(row.at) }))
}

export async function listTrades({ token, limit = 50 } = {}) {
  const where = token ? 'WHERE t.token = ?' : ''
  const args = token ? [token, limit] : [limit]
  const [rows] = await pool.query(
    `SELECT t.*, l.symbol, l.name, l.image_url FROM launchpad_trades t JOIN launchpad_launches l ON l.token = t.token ${where} ORDER BY t.traded_at DESC, t.id DESC LIMIT ?`,
    args,
  )
  return rows.map((row) => ({
    token: row.token,
    symbol: row.symbol,
    name: row.name,
    imageUrl: row.image_url,
    chainId: row.chain_id,
    logIndex: row.log_index,
    chainKey: chainKeyById(row.chain_id),
    txHash: row.tx_hash,
    trader: row.trader,
    side: row.side,
    ethWei: row.eth_wei,
    tokenWei: row.token_wei,
    priceWei: row.price_wei,
    quoteAmount: row.quote_amount ?? null,
    tradedAt: row.traded_at,
  }))
}

export async function saveTransfer(transfer) {
  await pool.query(
    `INSERT IGNORE INTO launchpad_transfers (token, source_chain_id, dest_chain_id, sender, receiver, amount_wei, fee_wei, tx_hash, message_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [transfer.token, transfer.sourceChainId, transfer.destChainId, transfer.sender, transfer.receiver, transfer.amountWei, transfer.feeWei, transfer.txHash, transfer.messageId],
  )
}

export async function updateTransfer({ sourceChainId, txHash, messageId, status }) {
  await pool.query('UPDATE launchpad_transfers SET message_id = ?, status = ? WHERE source_chain_id = ? AND tx_hash = ?', [messageId, status, sourceChainId, txHash])
}

export async function listTransfers({ sender, account, token, txHash, limit = 20 } = {}) {
  const clauses = []
  const args = []
  // Either end of the transfer: what a wallet's position needs, coins sent and coins received
  if (account) {
    clauses.push('(sender = ? OR receiver = ?)')
    args.push(account, account)
  }
  if (txHash) {
    clauses.push('tx_hash = ?')
    args.push(txHash)
  }
  if (sender) {
    clauses.push('sender = ?')
    args.push(sender)
  }
  if (token) {
    clauses.push('token = ?')
    args.push(token)
  }
  const [rows] = await pool.query(
    `SELECT * FROM launchpad_transfers ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`,
    [...args, limit],
  )
  return rows.map((row) => ({
    token: row.token,
    sourceChainId: row.source_chain_id,
    destChainId: row.dest_chain_id,
    sourceKey: chainKeyById(row.source_chain_id),
    destKey: chainKeyById(row.dest_chain_id),
    sender: row.sender,
    receiver: row.receiver,
    amountWei: row.amount_wei,
    feeWei: row.fee_wei,
    txHash: row.tx_hash,
    messageId: row.message_id,
    status: row.status,
    createdAt: row.created_at,
    at: Math.floor(new Date(row.created_at).getTime() / 1000),
  }))
}

export async function stats() {
  const [[row]] = await pool.query(
    `SELECT (SELECT COUNT(*) FROM launchpad_launches) AS launches, (SELECT COUNT(*) FROM launchpad_trades) AS trades, (SELECT COUNT(*) FROM launchpad_transfers) AS transfers`,
  )
  const prices = await pairUsdPrices().catch(() => ({}))
  const ethUsd = prices[zeroAddress]
  const [coins] = await pool.query(`${LAUNCH_SELECT}`)
  let above100k = 0
  let sustained100k = 0
  let valued = 0
  for (const coin of coins) {
    const cap = marketCapUsd(toLaunch(coin), ethUsd)
    if (cap == null) continue
    valued += 1
    if (cap >= 100_000) {
      above100k += 1
      if (Number(coin.active_hours) >= 6 && Number(coin.traders_24h) >= 5) sustained100k += 1
    }
  }
  const [[activity]] = await pool.query(`SELECT COUNT(DISTINCT token) AS active_coins, COUNT(DISTINCT trader) AS traders FROM launchpad_trades WHERE traded_at >= NOW() - INTERVAL 24 HOUR`)
  return {
    launches: Number(row.launches), trades: Number(row.trades), transfers: Number(row.transfers),
    active24h: Number(activity.active_coins), traders24h: Number(activity.traders),
    above100k: ethUsd > 0 ? above100k : null,
    sustained100k: ethUsd > 0 ? sustained100k : null,
    valued, asOf: new Date().toISOString(),
  }
}
