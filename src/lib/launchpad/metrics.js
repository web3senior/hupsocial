import { launchTotalSupply } from '@/lib/launchpad/protocol'

const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 })
export const metricUsd = (value) => value == null || !Number.isFinite(value) ? 'Unavailable' : usd.format(value)
export function marketCapUsd(launch, ethUsd) {
  if (!launch.lastPriceWei || !(ethUsd > 0)) return null
  return Number(BigInt(launch.lastPriceWei) * launchTotalSupply(launch) / 10n ** 18n) / 1e18 * ethUsd
}
export const volumeUsd = (launch, ethUsd) => ethUsd > 0 ? Number(launch.volume24hWei ?? 0) / 1e18 * ethUsd : null
