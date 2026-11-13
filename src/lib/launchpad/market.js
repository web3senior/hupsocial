/**
 * @file lib/launchpad/market.js
 * @description Onchain reads for one launch across every launch chain: is the factory there, is
 * the coin, what it costs on each side, how much is in use there, what CCIP charges.
 * Read-only on public RPCs, so it runs the same in the browser and in an API route.
 */

import { createPublicClient, erc20Abi, fallback, getAddress, http, parseAbi, zeroAddress } from 'viem'
import { LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS, FACTORY_DEPLOYER } from '@/config/launchpadChains'
import { ccipRouterAbi, quoterAbi, stateViewAbi, tokenAdminRegistryAbi } from '@/lib/launchpad/abis'
import { artifacts, bridgeMessage, factoryAddress, poolId, poolKey, priceFromSqrt, swapDirection, tokenIsCurrency0 } from '@/lib/launchpad/protocol'

const clients = {}

/** One cached client per launch chain, failing over across its known-good endpoints. */
export function publicClient(key) {
  if (!clients[key]) {
    const network = LAUNCH_CHAINS[key]
    clients[key] = createPublicClient({ chain: network.chain, transport: fallback(network.rpc.map((url) => http(url))) })
  }
  return clients[key]
}

export const configuredFactory = () => (FACTORY_DEPLOYER ? factoryAddress(FACTORY_DEPLOYER) : null)

/** Which launch chains have the factory placed. */
export async function readStack(factory = configuredFactory()) {
  if (!factory) return { factory: null, chains: {} }
  const entries = await Promise.all(
    LAUNCH_CHAIN_KEYS.map(async (key) => {
      const code = await publicClient(key)
        .getCode({ address: factory })
        .catch(() => undefined)
      return [key, Boolean(code && code !== '0x')]
    }),
  )
  return { factory, chains: Object.fromEntries(entries) }
}

/** The factory's record of a launch on one chain, or null where the coin is not launched there. */
export async function readLaunchRecord(key, token, factory = configuredFactory()) {
  if (!factory) return null
  try {
    return await publicClient(key).readContract({ address: factory, abi: artifacts.factoryAbi, functionName: 'getLaunch', args: [getAddress(token)] })
  } catch {
    return null
  }
}

/**
 * Price and supply in use on one chain; `launched: false` where nothing is there yet. Burn and mint
 * keeps totalSupply() at what is in use. `launchedAt` (unix seconds) dates the market's opening, from
 * the factory's record of the launch (0 for a coin from an earlier factory).
 * `quote` is the chain's pair (zeroAddress for ETH), and `price` is in whole pair units per whole
 * token at 18 decimals: lib/launchpad/pairs.js brings it to ETH.
 */
export async function readChainMarket(key, token, quote = zeroAddress, quoteDecimals = 18, factory = configuredFactory()) {
  const client = publicClient(key)
  const network = LAUNCH_CHAINS[key]
  const code = await client.getCode({ address: token })
  if (!code || code === '0x') return { key, launched: false }

  const tokenContract = { address: token, abi: artifacts.tokenAbi }
  const [slot, liquidity, supply, record, pool, poolTokens] = await Promise.all([
    client.readContract({ address: network.stateView, abi: stateViewAbi, functionName: 'getSlot0', args: [poolId(token, quote, factory)] }),
    client.readContract({ address: network.stateView, abi: stateViewAbi, functionName: 'getLiquidity', args: [poolId(token, quote, factory)] }),
    client.readContract({ ...tokenContract, functionName: 'totalSupply' }),
    readLaunchRecord(key, token, factory),
    client.readContract({ address: network.registry, abi: tokenAdminRegistryAbi, functionName: 'getPool', args: [token] }).catch(() => null),
    // The PoolManager holds every v4 pool's tokens, and this coin has one pool per chain
    client.readContract({ ...tokenContract, functionName: 'balanceOf', args: [network.poolManager] }),
  ])

  return {
    key,
    launched: true,
    price: priceFromSqrt(slot[0], tokenIsCurrency0(token, quote), quoteDecimals),
    sqrtPriceX96: slot[0],
    liquidity,
    poolTokens,
    inUse: supply,
    launchedAt: Number(record?.createdAt ?? 0),
    ccipPool: pool,
  }
}

/** ETH (for gas), the coin, and the chain's pair: what a buy spends, the same as `eth` on an ETH pair. */
export async function readBalances(key, token, account, quote = zeroAddress) {
  const client = publicClient(key)
  const [eth, balance, pair] = await Promise.all([
    client.getBalance({ address: account }),
    client.readContract({ address: token, abi: artifacts.tokenAbi, functionName: 'balanceOf', args: [account] }).catch(() => 0n),
    quote === zeroAddress ? null : client.readContract({ address: quote, abi: erc20Abi, functionName: 'balanceOf', args: [account] }).catch(() => 0n),
  ])
  return { eth, balance, pair: pair ?? eth }
}

// V4Quoter wraps any revert it does not expect as UnexpectedRevertBytes(bytes), and refuses a swap
// the pool can only fill in part with NotEnoughLiquidity(bytes32) inside it
const UNEXPECTED_REVERT = '0x6190b2b0'
const NOT_ENOUGH_LIQUIDITY_SELECTOR = '7a5ed734'
// Where the wrapped bytes start: 0x, the outer selector, then the offset and length words
const WRAPPED_AT = 2 + 8 + 64 + 64

/** The `code` of the error quoteSwap throws when the pool cannot take the whole amount. */
export const NOT_ENOUGH_LIQUIDITY = 'NOT_ENOUGH_LIQUIDITY'

const lacksLiquidity = (error) => {
  const raw = error?.walk?.((cause) => typeof cause?.raw === 'string')?.raw
  return Boolean(raw) && raw.startsWith(UNEXPECTED_REVERT) && raw.slice(WRAPPED_AT, WRAPPED_AT + 8) === NOT_ENOUGH_LIQUIDITY_SELECTOR
}

/**
 * V4Quoter is a revert-and-decode contract, so it is simulated rather than read. It quotes only a
 * swap the pool fills whole: one that would run out of liquidity throws with `code`
 * NOT_ENOUGH_LIQUIDITY and a message fit to show, rather than the quoter's raw selector.
 */
export async function quoteSwap(key, token, buy, amountIn, pool = poolKey(token)) {
  try {
    const { result } = await publicClient(key).simulateContract({
      address: LAUNCH_CHAINS[key].quoter,
      abi: quoterAbi,
      functionName: 'quoteExactInputSingle',
      args: [{ poolKey: pool, zeroForOne: swapDirection(token, buy, pool), exactAmount: amountIn, hookData: '0x' }],
    })
    return { amountOut: result[0], gasEstimate: result[1] }
  } catch (error) {
    if (!lacksLiquidity(error)) throw error
    const message = 'The pool does not have enough liquidity for that amount'
    throw Object.assign(new Error(message, { cause: error }), { code: NOT_ENOUGH_LIQUIDITY, shortMessage: message })
  }
}

const poolFinalityAbi = parseAbi(['function getAllowedFinalityConfig() view returns (bytes4)'])

const BUCKET = '(uint128 tokens, uint32 lastUpdated, bool isEnabled, uint128 capacity, uint128 rate)'
const poolLimitsAbi = parseAbi([
  `function getCurrentRateLimiterState(uint64 remoteChainSelector, bool fastFinality) view returns (${BUCKET} outbound, ${BUCKET} inbound)`,
  `function getCurrentOutboundRateLimiterState(uint64 remoteChainSelector) view returns (${BUCKET})`,
])

const toBucket = ({ tokens, isEnabled, capacity, rate }) => (isEnabled ? { tokens, capacity, rate } : null)

/**
 * How much the coin's pool lets leave one chain for the other right now. Chainlink's pool meters
 * each lane with a refilling bucket, set at launch and fixed for good: `normal` for moves that wait
 * for finality, `fast` for block-depth moves. Each is `{ tokens, capacity, rate }` (rate per second),
 * or null where that bucket is off; `fast` is null too on a pool from before fast moves.
 * The view already counts the refill since the last move.
 */
export async function readBridgeLimits(fromKey, toKey, pool) {
  const client = publicClient(fromKey)
  const selector = LAUNCH_CHAINS[toKey].selector
  const read = (fast) => client.readContract({ address: pool, abi: poolLimitsAbi, functionName: 'getCurrentRateLimiterState', args: [selector, fast] })
  try {
    const [[normal], [fast]] = await Promise.all([read(false), read(true)])
    return { normal: toBucket(normal), fast: toBucket(fast) }
  } catch {
    // A pool from before fast moves has only the one bucket each way
    const normal = await client.readContract({ address: pool, abi: poolLimitsAbi, functionName: 'getCurrentOutboundRateLimiterState', args: [selector] })
    return { normal: toBucket(normal), fast: null }
  }
}

// FinalityCodec: the low 16 bits are a block depth, InvalidRequestedFinality(bytes4, bytes4) its refusal
const BLOCK_DEPTH_MASK = 0xffff
const INVALID_FINALITY = '0xdf63778f'

/**
 * Whether a fast transfer, waiting the source chain's fastBlockDepth blocks instead of finality, can
 * go from one chain to the other right now, and if not why: the source finalizes in seconds anyway
 * ('chain'), the coin's pool takes no block depth that shallow ('pool'), the lane refuses it
 * ('lane'), or the quote failed for another reason ('error', with its message).
 */
export async function fastTransferStatus(fromKey, toKey, token, pool, receiver) {
  const depth = LAUNCH_CHAINS[fromKey].fastBlockDepth
  if (!depth) return { available: false, reason: 'chain' }
  const client = publicClient(fromKey)
  const allowed = await client.readContract({ address: pool, abi: poolFinalityAbi, functionName: 'getAllowedFinalityConfig' }).catch(() => '0x00000000')
  const allowedDepth = Number(BigInt(allowed) & BigInt(BLOCK_DEPTH_MASK))
  if (!allowedDepth || depth < allowedDepth) return { available: false, reason: 'pool' }
  try {
    await quoteCcipFee(fromKey, toKey, token, receiver, 1n, { fast: true })
    return { available: true }
  } catch (error) {
    const data = error?.cause?.data ?? error?.cause?.raw ?? error?.data
    const raw = typeof data === 'string' ? data : (data?.errorName ?? '')
    if (String(raw).startsWith(INVALID_FINALITY) || /InvalidRequestedFinality/.test(error?.message ?? '')) return { available: false, reason: 'lane' }
    return { available: false, reason: 'error', message: error?.shortMessage || error?.message || 'the quote failed' }
  }
}

/** What the source chain's CCIP router charges, in native ETH, to move `amount` to the other chain. */
export async function quoteCcipFee(fromKey, toKey, token, receiver, amount, { fast = false } = {}) {
  const message = bridgeMessage(token, receiver, amount, { fastBlockDepth: fast ? LAUNCH_CHAINS[fromKey].fastBlockDepth : null })
  const fee = await publicClient(fromKey).readContract({
    address: LAUNCH_CHAINS[fromKey].router,
    abi: ccipRouterAbi,
    functionName: 'getFee',
    args: [LAUNCH_CHAINS[toKey].selector, message],
  })
  return { message, fee }
}
