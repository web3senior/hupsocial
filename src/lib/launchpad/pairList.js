/**
 * @file lib/launchpad/pairList.js
 * @description The admin's list of tokenized stocks (launchpad_pairs), and the onchain checks a
 * token goes through before it is listed. Server-only.
 */

import { erc20Abi, getAddress, parseAbi } from 'viem'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { setListedStocks } from '@/config/launchpadStocks'
import { publicClient } from '@/lib/launchpad/market'
import { launchpadDb as pool } from '@/lib/launchpad/schema'
import { fetchUsdPrices } from '@/lib/prices'

const toStock = (row) => ({
  chainKey: row.chain_key,
  address: getAddress(row.address),
  symbol: row.symbol,
  company: row.company,
  decimals: Number(row.decimals),
  priceKey: row.price_key,
  enabled: Boolean(row.enabled),
  flags: (typeof row.flags_json === 'string' ? JSON.parse(row.flags_json) : row.flags_json) ?? [],
})

/** Every listed stock, enabled or not, oldest first. */
export async function listStocks() {
  const [rows] = await pool.query('SELECT * FROM launchpad_pairs ORDER BY created_at, chain_key')
  return rows.map(toStock)
}

let loadedAt = 0
let loading = null

/**
 * Hands the listed stocks to the shared registry (config/launchpadStocks.js) for this server
 * process, at most once a minute. Best-effort: a database that cannot be read leaves ETH only.
 */
export async function loadListedStocks() {
  if (Date.now() - loadedAt < 60_000) return
  loading ??= listStocks()
    .then((stocks) => {
      setListedStocks(stocks)
      loadedAt = Date.now()
      return stocks
    })
    .catch((error) => {
      console.error('[pairs] could not load the listed stocks:', error.message)
      return []
    })
    .finally(() => {
      loading = null
    })
  await loading
}

/** The listed stocks for a server component to pass to the page, or none when they cannot be read. */
export const readListedStocks = () => listStocks().catch(() => [])

export async function addStock(stock) {
  await pool.query(
    `INSERT INTO launchpad_pairs (chain_key, address, symbol, company, decimals, price_key, enabled, flags_json)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)
     ON DUPLICATE KEY UPDATE symbol = VALUES(symbol), company = VALUES(company), decimals = VALUES(decimals),
       price_key = VALUES(price_key), enabled = 1, flags_json = VALUES(flags_json)`,
    [stock.chainKey, stock.address, stock.symbol, stock.company, stock.decimals, stock.priceKey, JSON.stringify(stock.flags ?? [])],
  )
  loadedAt = 0
}

/** Changes a listed stock's company and price key, and refreshes its warning signs; keeps it enabled or not. */
export async function updateStock({ chainKey, address, company, priceKey, flags }) {
  const [result] = await pool.query('UPDATE launchpad_pairs SET company = ?, price_key = ?, flags_json = ? WHERE chain_key = ? AND address = ?', [
    company,
    priceKey,
    JSON.stringify(flags ?? []),
    chainKey,
    address,
  ])
  loadedAt = 0
  return result.affectedRows > 0
}

export async function setStockEnabled(chainKey, address, enabled) {
  const [result] = await pool.query('UPDATE launchpad_pairs SET enabled = ? WHERE chain_key = ? AND address = ?', [enabled ? 1 : 0, chainKey, address])
  loadedAt = 0
  return result.affectedRows > 0
}

// Functions whose presence is a warning sign: a call that succeeds means the token has the power
const PROBES = {
  pausable: parseAbi(['function paused() view returns (bool)']),
  blocklist: parseAbi(['function isBlacklisted(address) view returns (bool)', 'function isBlocklisted(address) view returns (bool)', 'function isFrozen(address) view returns (bool)']),
  rebasing: parseAbi(['function multiplier() view returns (uint256)', 'function sharesOf(address) view returns (uint256)', 'function scaledBalanceOf(address) view returns (uint256)']),
}
const PROBE_ARGS = { paused: [], multiplier: [] }

/**
 * What a token is on one chain, read onchain, with the warning signs it shows and its price. Throws
 * when there is no token there.
 */
export async function inspectToken(chainKey, rawAddress, priceKey) {
  if (!LAUNCH_CHAINS[chainKey]) throw new Error('Unknown chain')
  const address = getAddress(rawAddress)
  const client = publicClient(chainKey)
  const code = await client.getCode({ address })
  if (!code || code === '0x') throw new Error(`No contract at that address on ${LAUNCH_CHAINS[chainKey].name}`)

  const read = (functionName) => client.readContract({ address, abi: erc20Abi, functionName }).catch(() => null)
  const [symbol, name, decimals] = await Promise.all([read('symbol'), read('name'), read('decimals')])
  if (decimals == null) throw new Error('That contract does not answer like an ERC20 token')

  const flags = []
  for (const [flag, abi] of Object.entries(PROBES)) {
    const found = await Promise.all(
      abi.map((item) =>
        client
          .readContract({ address, abi: [item], functionName: item.name, args: PROBE_ARGS[item.name] ?? [address] })
          .then(() => true)
          .catch(() => false),
      ),
    )
    if (found.some(Boolean)) flags.push(flag)
  }

  let usd = null
  if (priceKey) usd = (await fetchUsdPrices([priceKey]).catch(() => new Map())).get(priceKey) ?? null

  return { chainKey, address, symbol, name, decimals: Number(decimals), flags, priceKey: priceKey || null, usd }
}
