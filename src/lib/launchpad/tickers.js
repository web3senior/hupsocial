/**
 * @file lib/launchpad/tickers.js
 * @description One coin per ticker on Hup. The factory cannot keep tickers unique across chains (a
 * squatter could take a coin's ticker on a chain it has not reached yet and block it there for
 * good), so Hup does it where it lists coins: a launch is refused when another coin
 * already holds its ticker, compared as protocol.js tickerKey. Server-only.
 */

import { launchpadDb as pool } from '@/lib/launchpad/schema'
import { tickerKey } from '@/lib/launchpad/protocol'

/**
 * Why a coin may not use this ticker on Hup, or null when it may.
 * @param {{symbol: string, token?: string}} coin `token` is the coin's own address, so its own
 *   launch never counts against it.
 * @returns {Promise<string|null>}
 */
export async function tickerConflict({ symbol, token = '' }) {
  const key = tickerKey(symbol)
  if (!key) return 'Give the coin a ticker'

  const self = token.toLowerCase()
  const [launches] = await pool.query('SELECT symbol FROM launchpad_launches WHERE symbol_key = ? AND LOWER(token) <> ? LIMIT 1', [key, self])
  if (launches.length) return `$${launches[0].symbol} is already taken on Hup`

  return null
}
