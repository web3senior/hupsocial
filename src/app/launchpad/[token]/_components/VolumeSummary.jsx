'use client'

import { useMemo } from 'react'
import { formatUnits, zeroAddress } from 'viem'
import { UserIcon } from '@phosphor-icons/react'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { useNow } from '@/hooks/launchpad/useNow'
import { formatCount, formatEth } from '@/lib/launchpad/format'
import { metricUsd } from '@/lib/launchpad/metrics'
import styles from './VolumeSummary.module.scss'

const DAY_S = 86_400
const share = new Intl.NumberFormat('en', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
const dollars = (value) => (value > 0 && value < 0.01 ? '<$0.01' : metricUsd(value))

/**
 * The last day's trading under the chart: total volume, one bar split into buys and sells, and
 * each side's trades, traders, volume and share. Follows the chart: one chain, or every chain on
 * the overview views.
 * @param {Array} props.trades Chart trades, oldest first: `{ chainKey, trader, side, ethWei, at }`.
 * @param {string|null} props.chainKey The chain shown, or null for every chain.
 */
export default function VolumeSummary({ trades = [], chainKey }) {
  const now = useNow()
  const { data: prices } = usePairPrices()
  const ethUsd = prices?.[zeroAddress]

  const sides = useMemo(() => {
    const since = now - DAY_S
    const recent = trades.filter((trade) => trade.at >= since && (!chainKey || trade.chainKey === chainKey))
    const tally = (side) => {
      const rows = recent.filter((trade) => trade.side === side)
      return {
        count: rows.length,
        traders: new Set(rows.map((trade) => trade.trader?.toLowerCase())).size,
        wei: rows.reduce((sum, trade) => sum + BigInt(trade.ethWei), 0n),
      }
    }
    return { buy: tally('buy'), sell: tally('sell') }
  }, [trades, chainKey, now])

  const total = sides.buy.wei + sides.sell.wei
  const buyShare = total > 0n ? Number((sides.buy.wei * 10_000n) / total) / 10_000 : 0.5
  const money = (wei) => (ethUsd > 0 ? dollars(Number(formatUnits(wei, 18)) * ethUsd) : formatEth(wei))

  const side = (key, label) => {
    const data = sides[key]
    const part = total > 0n ? (key === 'buy' ? buyShare : 1 - buyShare) : 0
    return (
      <div className={styles[`volume__side--${key}`]}>
        <strong>{formatCount(data.count)} {data.count === 1 ? label : `${label}s`}</strong>
        <span className={styles.volume__detail}>
          <UserIcon size={14} weight="fill" aria-label="Traders" /> {formatCount(data.traders)}
          <i aria-hidden="true">·</i>{money(data.wei)}
          <i aria-hidden="true">·</i>{share.format(part)}
        </span>
      </div>
    )
  }

  return (
    <section className={styles.volume} aria-label="24 hour volume">
      <span className={styles.volume__label}>Volume · 24h{chainKey ? ` · ${LAUNCH_CHAINS[chainKey].shortName}` : ''}</span>
      <strong className={styles.volume__total} title={formatEth(total)}>{money(total)}</strong>
      <div
        className={styles.volume__bar}
        role="img"
        aria-label={`${share.format(buyShare)} buys, ${share.format(1 - buyShare)} sells`}
        style={{ '--buy': total > 0n ? buyShare : 0.5 }}
      >
        <span className={styles.volume__buys} />
        <span className={styles.volume__sells} />
      </div>
      <div className={styles.volume__sides}>
        {side('buy', 'buy')}
        {side('sell', 'sell')}
      </div>
    </section>
  )
}
