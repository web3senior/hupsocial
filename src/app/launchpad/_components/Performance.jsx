'use client'

import InfoHint from '@/components/ui/InfoHint'
import { useStats } from '@/hooks/launchpad/useLaunches'
import { formatCount } from '@/lib/launchpad/format'
import styles from './Performance.module.scss'

/** The launchpad in five numbers, in one row; how they are counted sits behind the hint. */
export default function Performance() {
  const { data, error } = useStats()
  // Before the first launch every figure is zero, and a row of zeros says less than no row
  if (data?.launches === 0) return null

  const items = [
    ['Coins launched', data?.launches],
    ['Active · 24h', data?.active24h],
    ['Traders · 24h', data?.traders24h],
    ['Above $100k', data?.above100k],
    ['$100k and still trading', data?.sustained100k],
  ]
  return (
    <section className={styles.performance} aria-labelledby="performance-title">
      <h2 id="performance-title" className={styles.performance__title}>
        Launchpad at a glance
        <InfoHint label="How these are counted">
          Based on trades recorded by Hup. Market caps use the last recorded trade and current ETH/USD; {data?.valued ?? 0} coins have
          valuations. Still trading means trades in at least 6 hours and 5 unique traders over 24 hours. A current snapshot, not
          historical survival.
        </InfoHint>
      </h2>
      <dl className={styles.performance__grid}>
        {items.map(([label, value]) => (
          <div key={label} className={styles.performance__item}>
            <dt>{label}</dt>
            <dd>{value == null ? (error ? 'Unavailable' : '—') : formatCount(value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
