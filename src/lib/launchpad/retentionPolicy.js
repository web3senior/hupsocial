import { GRADUATION_MARKET_CAP_ETH } from '@/config/launchpadChains'
import { launchTotalSupply } from '@/lib/launchpad/protocol'

export const UPDATE_MAX_CHARS = 2000
export const UPDATE_INTERVAL_SECONDS = 3600
export const ALERT_INTERVAL_SECONDS = 3600
export const MILESTONE_INTERVAL_SECONDS = 86400

export function updateText(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text || text.length > UPDATE_MAX_CHARS) return null
  return text
}

export const isLaunchCreator = (launch, wallet) => Boolean(wallet && launch.creator.toLowerCase() === wallet.toLowerCase())

/** Recorded samples support a milestone; they cannot prove a continuously traded price. */
export function sustainedMilestones(launch, trades, ethUsd, now = Date.now()) {
  const end = Math.floor(now / 1000)
  const samples = trades.filter((trade) => trade.at >= end - 3 * 3600 && trade.at <= end).sort((a, b) => a.at - b.at)
  if (!samples.length || samples[0].at > end - 2 * 3600 || samples.at(-1).at < end - 15 * 60) return []
  if (new Set(samples.map((trade) => trade.trader.toLowerCase())).size < 5) return []
  if (new Set(samples.map((trade) => Math.floor(trade.at / 3600))).size < 3) return []
  const supply = launchTotalSupply(launch)
  const caps = samples.map((trade) => Number(BigInt(trade.priceWei) * supply / 10n ** 18n) / 1e18)
  if (caps.some((cap) => !Number.isFinite(cap) || cap <= 0)) return []
  const minimum = Math.min(...caps)
  const milestones = []
  if (ethUsd > 0 && Number.isFinite(ethUsd)) {
    if (minimum * ethUsd >= 1_000_000) milestones.push({ key: 'cap-1m', label: '$1m market cap' })
    if (minimum * ethUsd >= 100_000) milestones.push({ key: 'cap-100k', label: '$100k market cap' })
  }
  if (minimum >= GRADUATION_MARKET_CAP_ETH) milestones.push({ key: 'graduation', label: 'graduation' })
  return milestones
}
