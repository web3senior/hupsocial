/**
 * @file lib/launchpad/graduation.js
 * @description The graduation milestone (config/launchpadChains.js GRADUATION_MARKET_CAP_ETH): how far a
 * coin's market cap, price x its 1B worldwide supply, has come. Pure, so the directory (from the
 * last recorded trade) and the coin page (from live markets) measure it the same way.
 */

import { parseEther } from 'viem'
import { GRADUATION_MARKET_CAP_ETH } from '@/config/launchpadChains'
import { SUPPLY_UNIT } from '@/lib/launchpad/protocol'

export const GRADUATION_WEI = parseEther(String(GRADUATION_MARKET_CAP_ETH))

/** Market cap in wei from a price in wei per whole token (lib/launchpad/protocol.js priceFromSqrt). */
export const marketCapWei = (priceWei) => (BigInt(priceWei ?? 0) * SUPPLY_UNIT) / 10n ** 18n

/**
 * @param {bigint|string|null} priceWei
 * @returns {{cap: bigint, progress: number, graduated: boolean}} progress runs 0 to 1
 */
export function graduationOf(priceWei) {
  const cap = marketCapWei(priceWei)
  const progress = cap >= GRADUATION_WEI ? 1 : Number((cap * 10_000n) / GRADUATION_WEI) / 10_000
  return { cap, progress, graduated: cap >= GRADUATION_WEI }
}
