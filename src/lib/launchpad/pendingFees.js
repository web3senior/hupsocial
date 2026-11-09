/**
 * @file lib/launchpad/pendingFees.js
 * @description Fees a locked launch position has earned in its pool but nobody has collected yet.
 * The same math v4 runs on a zero-liquidity decrease: fee growth inside the range since the
 * position last settled, times its liquidity. Read-only, so the fee card can say what a collect
 * will credit before anyone sends it.
 */

import { getAddress, pad, toHex } from 'viem'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { positionManagerAbi, stateViewAbi } from '@/lib/launchpad/abis'
import { publicClient } from '@/lib/launchpad/market'
import { BPS, poolIdOfKey, PROTOCOL_SHARE_BPS } from '@/lib/launchpad/protocol'

const Q128 = 1n << 128n
const MAX_UINT256 = (1n << 256n) - 1n

// PositionInfo packs tickLower at bit 8 and tickUpper at bit 32, as signed 24-bit ints
const int24At = (info, offset) => {
  const raw = Number((info >> BigInt(offset)) & 0xffffffn)
  return raw >= 0x800000 ? raw - 0x1000000 : raw
}

// Fee growth is a wrapping uint256 counter, so the difference is taken mod 2^256
const owed = (inside, last, liquidity) => (((inside - last) & MAX_UINT256) * liquidity) / Q128

/**
 * The creator's part of `{ quote, coins }` fees, as the locker splits them: the protocol share
 * rounds down and the creator gets the rest. Null in, null out.
 */
export function creatorShare(fees) {
  if (!fees) return null
  const hup = (amount) => (amount * BigInt(PROTOCOL_SHARE_BPS)) / BigInt(BPS)
  return { quote: fees.quote - hup(fees.quote), coins: fees.coins - hup(fees.coins) }
}

/**
 * Uncollected fees on one chain, split into the pair (`quote`) and the coin (`coins`), before the
 * creator/protocol split.
 */
export async function readPendingFees(chainKey, positionTokenId, token) {
  const network = LAUNCH_CHAINS[chainKey]
  const client = publicClient(chainKey)
  const tokenId = BigInt(positionTokenId)
  const [key, info] = await client.readContract({ address: network.positionManager, abi: positionManagerAbi, functionName: 'getPoolAndPositionInfo', args: [tokenId] })
  const id = poolIdOfKey(key)
  const tickLower = int24At(info, 8)
  const tickUpper = int24At(info, 32)
  const [[inside0, inside1], [liquidity, last0, last1]] = await Promise.all([
    client.readContract({ address: network.stateView, abi: stateViewAbi, functionName: 'getFeeGrowthInside', args: [id, tickLower, tickUpper] }),
    client.readContract({
      address: network.stateView,
      abi: stateViewAbi,
      functionName: 'getPositionInfo',
      args: [id, network.positionManager, tickLower, tickUpper, pad(toHex(tokenId), { size: 32 })],
    }),
  ])
  const fees0 = owed(inside0, last0, liquidity)
  const fees1 = owed(inside1, last1, liquidity)
  const tokenIs0 = getAddress(key.currency0) === getAddress(token)
  return tokenIs0 ? { quote: fees1, coins: fees0 } : { quote: fees0, coins: fees1 }
}
