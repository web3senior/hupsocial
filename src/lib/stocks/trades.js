/**
 * @file lib/stocks/trades.js
 * @description A wallet's stock trade history. Server-only.
 *
 * Trades from a stock's page are recorded here; basket trades are already booked against their
 * basket (stock_basket_trades) and the history reads both. A trade is written only after its
 * receipt is read from the chain: the named wallet sent it (directly, or as a smart wallet's user
 * operation), it succeeded, and the stock really moved in or out of that wallet. Shares and dollars
 * come from the receipt's own transfers, never from figures the browser sent, so nothing posted
 * here can record a trade that didn't happen. Trades are public onchain, so the history is too.
 *
 * A trade paid in, or sold into, the native coin moves no stablecoin. The native side doesn't show
 * up as a token transfer, so it is read from KyberSwap's own Swapped event in the same receipt, and
 * valued at the coin's market price.
 */

import { decodeEventLog, formatUnits, getAddress, isAddress, parseAbiItem } from 'viem'
import { basketDb } from '@/lib/stocks/schema'
import { getServerPublicClient } from '@/lib/serverPublicClient'
import { NATIVE_TOKEN, issuerByChain } from '@/config/stocks'
import { fetchUsdPrices, priceKeyFor } from '@/lib/prices'
import { universeByAddress } from '@/lib/stocks/universe'
import { ownerFlows, sentBy, sideOf } from '@/lib/stocks/baskets'

const HISTORY_MAX = 100
const badTrade = (message, status = 400) => Object.assign(new Error(message), { status })

// KyberSwap's router event for every swap it runs, with NATIVE_TOKEN standing for the native coin
// (read off Base's router logs 2026-11-20)
const SWAPPED = parseAbiItem(
  'event Swapped(address sender, address srcToken, address dstToken, address dstReceiver, uint256 spentAmount, uint256 returnAmount)'
)

/**
 * The native coin this wallet spent on, or got for, the stock, from Kyber's Swapped event; 0n when
 * the receipt has no such swap.
 */
const nativeLeg = (receipt, wallet, stockAddress, side) => {
  const native = getAddress(NATIVE_TOKEN)
  for (const log of receipt.logs) {
    let event
    try {
      event = decodeEventLog({ abi: [SWAPPED], data: log.data, topics: log.topics })
    } catch {
      continue
    }
    const { srcToken, dstToken, dstReceiver, spentAmount, returnAmount } = event.args
    if (getAddress(dstReceiver) !== wallet) continue
    if (side === 'buy' && getAddress(srcToken) === native && getAddress(dstToken) === stockAddress) return spentAmount
    if (side === 'sell' && getAddress(srcToken) === stockAddress && getAddress(dstToken) === native) return returnAmount
  }
  return 0n
}

/**
 * Verifies one swap's receipt and records it.
 * @returns {Promise<{side: string, ticker: string, shares: number, usd: number, txHash: string}>}
 */
export const recordStockTrade = async ({ chainId, txHash, token = null, owner }) => {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash)) || (token && !isAddress(token)) || !isAddress(owner ?? '')) throw badTrade('Bad trade')
  const issuer = issuerByChain(chainId)
  if (!issuer) throw badTrade('Unknown chain')
  const universe = await universeByAddress(issuer.key)

  const client = getServerPublicClient(issuer.chainId)
  if (!client) throw badTrade('Chain unavailable', 503)
  const receipt = await client.getTransactionReceipt({ hash: txHash }).catch(() => null)
  if (!receipt) throw badTrade('Transaction not found yet', 404)
  if (receipt.status !== 'success') throw badTrade('That transaction failed')
  const wallet = getAddress(owner)
  if (!sentBy(receipt, wallet)) throw badTrade('That transaction was not sent by this wallet', 403)

  // With no token named, the stock is read from the receipt: the listed stock whose transfers moved
  // in or out of the wallet (so a trade can be recorded from its hash alone, as a backfill does)
  const stockAddress = token
    ? getAddress(token)
    : [...new Set(receipt.logs.map((log) => getAddress(log.address)))].find(
        (address) => universe.has(address) && sideOf(ownerFlows(receipt, wallet, [address]).get(address))
      )
  const stock = stockAddress ? universe.get(stockAddress) : null
  if (!stock) throw badTrade(token ? 'Not a listed stock' : 'No listed stock moved in that transaction')

  const cash = getAddress(issuer.cash.address)
  const flows = ownerFlows(receipt, wallet, [stockAddress, cash])
  const stockFlow = flows.get(stockAddress)
  const side = sideOf(stockFlow)
  if (!side) throw badTrade('No stock moved in that transaction')
  const units = Number(formatUnits(side === 'buy' ? stockFlow.in - stockFlow.out : stockFlow.out - stockFlow.in, stock.decimals))
  const shares = units * (stock.multiplier || 1)
  const cashFlow = flows.get(cash)
  // A trade moves money the other way: the stablecoin, or the native coin through Kyber, out on a
  // buy and in on a sell. Stock that merely arrived or left with no payment is a transfer, not a
  // trade, and isn't recorded as one.
  const paidInCash = side === 'buy' ? cashFlow.out > cashFlow.in : cashFlow.in > cashFlow.out
  const nativeAmount = paidInCash ? 0n : nativeLeg(receipt, wallet, stockAddress, side)
  if (!paidInCash && nativeAmount === 0n) throw badTrade(`No ${issuer.cash.symbol} or ${issuer.native.symbol} moved the other way: a transfer, not a trade`)
  let usd
  if (paidInCash) {
    usd = Math.abs(Number(formatUnits(cashFlow.in, issuer.cash.decimals)) - Number(formatUnits(cashFlow.out, issuer.cash.decimals)))
  } else {
    // The coin at today's price (a late backfill drifts, which is fine for a history line); with
    // no price at all, the stock's own market price stands in
    const key = priceKeyFor(issuer.chainId, '0x0000000000000000000000000000000000000000')
    const coinUsd = (await fetchUsdPrices([key]).catch(() => new Map())).get(key)
    usd = coinUsd ? Number(formatUnits(nativeAmount, 18)) * coinUsd : units * (stock.price || 0)
  }
  usd = Math.round(usd * 100) / 100

  // When the trade happened is its block's time, not when it was posted here (a backfill is late)
  const block = await client.getBlock({ blockNumber: receipt.blockNumber }).catch(() => null)
  const tradedAt = block ? Number(block.timestamp) : Math.floor(Date.now() / 1000)

  // A receipt posted twice (a retry, a second tab) is one trade
  await basketDb.query(
    'INSERT IGNORE INTO stock_trades (owner, chain_id, tx_hash, side, token, ticker, shares, usd, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, FROM_UNIXTIME(?))',
    [wallet, issuer.chainId, txHash.toLowerCase(), side, stockAddress, stock.ticker, shares.toFixed(18), usd, tradedAt]
  )
  return { side, ticker: stock.ticker, shares, usd, txHash: txHash.toLowerCase() }
}

/**
 * A wallet's trades, newest first: its stock-page trades and its basket trades together, optionally
 * for one ticker. Basket trades carry no share count (their booking predates it), only dollars.
 * @returns {Promise<{source: 'stock'|'basket', basketId: number|null, chainId: number, txHash: string, side: string, token: string, ticker: string|null, shares: number|null, usd: number, createdAt: string}[]>}
 */
export const listStockTrades = async (owner, { ticker = null } = {}) => {
  if (!isAddress(owner ?? '')) throw badTrade('Bad wallet')
  const wallet = getAddress(owner)
  const wanted = ticker ? String(ticker).toUpperCase().replace(/^\$/, '') : null

  const [direct] = await basketDb.query(
    `SELECT chain_id, tx_hash, side, token, ticker, shares, usd, created_at FROM stock_trades
     WHERE owner = ?${wanted ? ' AND ticker = ?' : ''} ORDER BY created_at DESC LIMIT ?`,
    wanted ? [wallet, wanted, HISTORY_MAX] : [wallet, HISTORY_MAX]
  )
  const [basket] = await basketDb.query(
    'SELECT basket_id, chain_id, tx_hash, side, token, usd, created_at FROM stock_basket_trades WHERE owner = ? ORDER BY created_at DESC LIMIT ?',
    [wallet, HISTORY_MAX]
  )

  // Basket rows name a token, not a ticker: resolve it from the issuer's list for that chain
  const tickerOf = new Map()
  for (const chainId of new Set(basket.map((row) => Number(row.chain_id)))) {
    const issuer = issuerByChain(chainId)
    if (!issuer) continue
    for (const [address, stock] of await universeByAddress(issuer.key).catch(() => new Map()))
      tickerOf.set(`${chainId}:${address}`, stock.ticker)
  }

  const rows = [
    ...direct.map((row) => ({
      source: 'stock',
      basketId: null,
      chainId: Number(row.chain_id),
      txHash: row.tx_hash,
      side: row.side,
      token: row.token,
      ticker: row.ticker,
      shares: Number(row.shares),
      usd: Number(row.usd),
      createdAt: row.created_at,
    })),
    ...basket.map((row) => ({
      source: 'basket',
      basketId: Number(row.basket_id),
      chainId: Number(row.chain_id),
      txHash: row.tx_hash,
      side: row.side,
      token: row.token,
      ticker: tickerOf.get(`${Number(row.chain_id)}:${getAddress(row.token)}`) ?? null,
      shares: null,
      usd: Number(row.usd),
      createdAt: row.created_at,
    })),
  ]
  return rows
    .filter((row) => !wanted || row.ticker === wanted)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, HISTORY_MAX)
}

/**
 * Everyone's latest trades through Hup, optionally for one ticker: stock-page trades only. Basket
 * trades stay out of this feed, since a shared basket promises its amounts stay private; each
 * trader still sees their own in listStockTrades.
 * @returns {Promise<{owner: string, chainId: number, txHash: string, side: string, token: string, ticker: string, shares: number, usd: number, createdAt: string}[]>}
 */
export const listRecentTrades = async ({ ticker = null, limit = 50 } = {}) => {
  const wanted = ticker ? String(ticker).toUpperCase().replace(/^\$/, '') : null
  const size = Math.min(Math.max(Number(limit) || 50, 1), HISTORY_MAX)
  const [rows] = await basketDb.query(
    `SELECT owner, chain_id, tx_hash, side, token, ticker, shares, usd, created_at FROM stock_trades
     ${wanted ? 'WHERE ticker = ?' : ''} ORDER BY created_at DESC LIMIT ?`,
    wanted ? [wanted, size] : [size]
  )
  return rows.map((row) => ({
    owner: row.owner,
    chainId: Number(row.chain_id),
    txHash: row.tx_hash,
    side: row.side,
    token: row.token,
    ticker: row.ticker,
    shares: Number(row.shares),
    usd: Number(row.usd),
    createdAt: row.created_at,
  }))
}

/**
 * Hup's stock trading in three figures, over every verified trade: stock-page and basket trades
 * together (totals only, so a private basket's amounts are never exposed one by one).
 * @returns {Promise<{trades: number, traders: number, volumeUsd: number}>}
 */
export const tradeStats = async () => {
  const [[row]] = await basketDb.query(
    `SELECT COUNT(*) AS trades, COUNT(DISTINCT owner) AS traders, COALESCE(SUM(usd), 0) AS volume FROM (
       SELECT owner, usd FROM stock_trades
       UNION ALL
       SELECT owner, usd FROM stock_basket_trades
     ) AS every_trade`
  )
  return { trades: Number(row.trades) || 0, traders: Number(row.traders) || 0, volumeUsd: Number(row.volume) || 0 }
}
