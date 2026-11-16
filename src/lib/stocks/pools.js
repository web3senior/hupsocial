/**
 * @file lib/stocks/pools.js
 * @description The direct Aerodrome paths a stock trade can take through HupStockRouter.
 * Server-only.
 *
 * A path is the tokens a trade passes through and each hop's pool tick spacing. Two shapes are
 * tried: straight from the stablecoin to the stock, and through the chain's WETH (on Robinhood
 * Chain most stock pools pair with WETH). Every pool comes from the chain's Aerodrome CL factory
 * and must hold liquidity; at most the two deepest pools per hop are kept, so a quote compares a
 * handful of paths, not dozens. Which path pays the most is decided by quoting them all in the
 * browser (lib/stocks/swap.js), since only a quote knows the real price for that amount.
 */

import { getAddress, isAddressEqual, parseAbi, zeroAddress } from 'viem'
import { getServerPublicClient } from '@/lib/serverPublicClient'
import { issuerByChain } from '@/config/stocks'

const TICK_SPACINGS = [1, 10, 50, 100, 200, 2000]
const POOLS_PER_HOP = 2
const CACHE_TTL_MS = 30 * 60_000

const factoryAbi = parseAbi(['function getPool(address tokenA, address tokenB, int24 tickSpacing) view returns (address)'])
const poolAbi = parseAbi(['function liquidity() view returns (uint128)'])

const cache = new Map()

// The canonical Multicall3, deployed on both chains (checked 2026-11-16). Named here rather than
// read from the chain definition, which a long-lived server client may hold from before it was added.
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11'

/** The deepest live pools between two tokens, as tick spacings, deepest first. */
const hopSpacings = async (client, factory, tokenA, tokenB) => {
  const pools = await client.multicall({
    contracts: TICK_SPACINGS.map((spacing) => ({
      address: factory,
      abi: factoryAbi,
      functionName: 'getPool',
      args: [tokenA, tokenB, spacing],
    })),
    allowFailure: true,
    multicallAddress: MULTICALL3,
  })
  // Every lookup failing is the RPC, not an absence of pools: throw so it isn't cached as "none"
  if (pools.every((item) => item.status !== 'success'))
    throw new Error(pools[0]?.error?.shortMessage || pools[0]?.error?.message || 'Pool lookup failed')
  const found = TICK_SPACINGS.map((spacing, index) => ({
    spacing,
    pool: pools[index]?.status === 'success' ? pools[index].result : zeroAddress,
  })).filter((item) => !isAddressEqual(item.pool, zeroAddress))
  if (!found.length) return []
  const depth = await client.multicall({
    contracts: found.map((item) => ({ address: item.pool, abi: poolAbi, functionName: 'liquidity' })),
    allowFailure: true,
    multicallAddress: MULTICALL3,
  })
  return found
    .map((item, index) => ({ ...item, liquidity: depth[index]?.status === 'success' ? depth[index].result : 0n }))
    .filter((item) => item.liquidity > 0n)
    .sort((a, b) => (b.liquidity > a.liquidity ? 1 : b.liquidity < a.liquidity ? -1 : 0))
    .slice(0, POOLS_PER_HOP)
    .map((item) => item.spacing)
}

/**
 * Every direct path from `tokenIn` to `tokenOut` worth quoting, cached for half an hour.
 * @returns {Promise<{tokens: string[], tickSpacings: number[]}[]>}
 */
export const findPaths = async (chainId, tokenIn, tokenOut) => {
  const issuer = issuerByChain(chainId)
  const client = getServerPublicClient(chainId)
  if (!issuer?.router || !client) return []
  const from = getAddress(tokenIn)
  const to = getAddress(tokenOut)
  const key = `${chainId}:${from}:${to}`
  const cached = cache.get(key)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.paths

  const { factory } = issuer.router
  const weth = getAddress(issuer.router.weth)
  const paths = []

  for (const spacing of await hopSpacings(client, factory, from, to)) paths.push({ tokens: [from, to], tickSpacings: [spacing] })

  if (!isAddressEqual(from, weth) && !isAddressEqual(to, weth)) {
    const [first, second] = await Promise.all([hopSpacings(client, factory, from, weth), hopSpacings(client, factory, weth, to)])
    for (const a of first) for (const b of second) paths.push({ tokens: [from, weth, to], tickSpacings: [a, b] })
  }

  cache.set(key, { at: Date.now(), paths })
  return paths
}
