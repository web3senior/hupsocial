/**
 * @file lib/stocks/stars.js
 * @description A wallet's starred stocks. Server-only.
 *
 * Stars are kept by underlying ticker, so starring NVDA covers Coinbase's NVDAc and Robinhood's
 * NVDA alike. A ticker is accepted by shape, not looked up: a star on a stock that later leaves
 * both issuers' lists is harmless and simply matches nothing.
 */

import { basketDb } from '@/lib/stocks/schema'

const TICKER_PATTERN = /^[A-Z][A-Z0-9.]{0,11}$/
// Far past any real watchlist; it only bounds what one wallet can write
const MAX_STARS = 300

const badStar = (message) => Object.assign(new Error(message), { status: 400 })

/** A ticker as stored: upper-case, no leading $, or null when it isn't one. */
export const normalizeTicker = (value) => {
  const ticker = String(value ?? '').trim().toUpperCase().replace(/^\$/, '')
  return TICKER_PATTERN.test(ticker) ? ticker : null
}

/** The wallet's starred tickers, oldest first. */
export const listStars = async (owner) => {
  const [rows] = await basketDb.query('SELECT ticker FROM stock_stars WHERE owner = ? ORDER BY created_at, ticker', [owner])
  return rows.map((row) => row.ticker)
}

/**
 * Stars or unstars one ticker; starring twice is a no-op.
 * @returns {Promise<string[]>} The wallet's stars afterwards.
 */
export const setStar = async (owner, value, starred) => {
  const ticker = normalizeTicker(value)
  if (!ticker) throw badStar('Not a ticker')
  if (starred) {
    const [[{ count }]] = await basketDb.query('SELECT COUNT(*) AS count FROM stock_stars WHERE owner = ?', [owner])
    if (Number(count) >= MAX_STARS) throw badStar(`You can star up to ${MAX_STARS} stocks`)
    await basketDb.query('INSERT IGNORE INTO stock_stars (owner, ticker) VALUES (?, ?)', [owner, ticker])
  } else {
    await basketDb.query('DELETE FROM stock_stars WHERE owner = ? AND ticker = ?', [owner, ticker])
  }
  return listStars(owner)
}

/**
 * Adds the stars a visitor made before signing in. Only adds, never removes, and stays under the
 * cap: whatever doesn't fit is dropped rather than failing the sign-in.
 * @returns {Promise<string[]>} The wallet's stars afterwards.
 */
export const mergeStars = async (owner, values) => {
  const current = new Set(await listStars(owner))
  const room = Math.max(0, MAX_STARS - current.size)
  const adding = [...new Set((Array.isArray(values) ? values : []).map(normalizeTicker).filter(Boolean))].filter((ticker) => !current.has(ticker)).slice(0, room)
  if (adding.length) {
    await basketDb.query(`INSERT IGNORE INTO stock_stars (owner, ticker) VALUES ${adding.map(() => '(?, ?)').join(', ')}`, adding.flatMap((ticker) => [owner, ticker]))
  }
  return listStars(owner)
}
