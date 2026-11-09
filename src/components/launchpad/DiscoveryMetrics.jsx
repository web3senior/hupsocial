'use client'

import { zeroAddress } from 'viem'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { marketCapUsd, metricUsd, volumeUsd } from '@/lib/launchpad/metrics'
import { formatCount } from '@/lib/launchpad/format'
import styles from './DiscoveryMetrics.module.scss'

export default function DiscoveryMetrics({ launch }) {
  const { data: prices } = usePairPrices()
  const ethUsd = prices?.[zeroAddress]
  return (
    <span className={styles.metrics}>
      <span title="Worldwide supply valued at the last recorded trade; not a live quote">Market cap <strong>{metricUsd(marketCapUsd(launch, ethUsd))}</strong></span>
      <span>24h volume <strong>{metricUsd(volumeUsd(launch, ethUsd))}</strong></span>
      <span title="Indexed balances; may be incomplete and include infrastructure wallets">Indexed holders <strong>{launch.holderCount == null ? 'Not indexed' : formatCount(launch.holderCount)}</strong></span>
      <span>24h traders <strong>{formatCount(launch.traders24h)}</strong></span>
    </span>
  )
}
