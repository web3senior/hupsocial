/**
 * @file api/v1/launchpad/index-targets/route.js
 * @description GET lists every Hup coin's pool on each of its chains, for the trade indexer
 * (cidex `launchpad-trades.js`): it reads each pool's Swap logs from the chain's PoolManager and
 * posts the transactions to /api/v1/launchpad/trades, which verifies and stores them. A chain still
 * waiting for its launch is listed too, so a launch Hup was never told about is still indexed once
 * the coin exists there. `factory` and `chains` are for the launch indexer (cidex
 * `launchpad-launches.js`), which walks the factory's launches on every chain to list the ones Hup
 * was never told about. Public data only.
 */

import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS, launchChainById } from '@/config/launchpadChains'
import { configuredFactory } from '@/lib/launchpad/market'
import { launchpadDb as pool } from '@/lib/launchpad/schema'
import { deserializeParams, pairOf, poolId } from '@/lib/launchpad/protocol'
import { fail, ok } from '@/lib/launchpad/respond'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const [rows] = await pool.query(
      `SELECT l.token, l.factory, l.params_json, l.created_at, c.chain_id, c.status, c.launched_at
         FROM launchpad_launches l JOIN launchpad_launch_chains c ON c.token = l.token
        ORDER BY l.created_at, c.chain_id`,
    )
    const targets = rows.flatMap((row) => {
      const network = launchChainById(row.chain_id)
      if (!network) return []
      const params = deserializeParams(typeof row.params_json === 'string' ? JSON.parse(row.params_json) : row.params_json)
      const { quote } = pairOf(network.key, params)
      return [
        {
          token: row.token,
          chainId: network.chain.id,
          chainKey: network.key,
          poolManager: LAUNCH_CHAINS[network.key].poolManager,
          rpc: LAUNCH_CHAINS[network.key].rpc,
          // Every pool names the factory that launched its coin as its hook
          poolId: poolId(row.token, quote, row.factory),
          launched: row.status === 'launched',
          // Where a first scan starts: the chain's launch, or the coin's first launch anywhere
          since: Math.floor(new Date(row.launched_at ?? row.created_at).getTime() / 1000),
        },
      ]
    })
    const chains = LAUNCH_CHAIN_KEYS.map((key) => ({ chainId: LAUNCH_CHAINS[key].chain.id, chainKey: key, rpc: LAUNCH_CHAINS[key].rpc }))
    return ok({ targets, factory: configuredFactory(), chains })
  } catch (error) {
    return fail(error)
  }
}
