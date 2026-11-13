'use client'

import Link from 'next/link'
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'
import InfoHint from '@/components/ui/InfoHint'
import Shimmer from '@/components/ui/Shimmer'
import { LaunchArt, LaunchChains, formatChange, launchTrend, useLaunchUsd } from '@/components/launchpad/LaunchCard'
import { useLaunches } from '@/hooks/launchpad/useLaunches'
import useRailScroll from '@/hooks/launchpad/useRailScroll'
import { timeAgo } from '@/lib/launchpad/format'
import { metricUsd } from '@/lib/launchpad/metrics'
import styles from './TopTokens.module.scss'

const SHOWN = 12

/** One compact card: art, name and age on the left, market cap and the week's change on the right. */
function TopTokenCard({ launch }) {
  const { cap } = useLaunchUsd(launch)
  const { change, direction } = launchTrend(launch)
  return (
    <li className={styles.top__card}>
      <Link href={`/launchpad/${launch.token}`} className={styles.top__link} title={launch.name}>
        <LaunchArt launch={launch} className={styles.top__art} />
        <span className={styles.top__body}>
          <span className={styles.top__nameRow}>
            <strong>{launch.name}</strong>
            <span>{launch.symbol}</span>
          </span>
          <span className={styles.top__meta}>
            {timeAgo(launch.createdAt, { narrow: true })}
            <LaunchChains chains={launch.chains} size={14} />
          </span>
        </span>
        <span className={styles.top__figures}>
          <strong>{metricUsd(cap)}</strong>
          {change != null && <span className={styles[`top__change--${direction}`]}>{formatChange(change)}</span>}
        </span>
      </Link>
    </li>
  )
}

/**
 * Recently launched
 * The rail above the directory: the most recently launched coins, newest first. It scrolls rather than wraps,
 * so it stays one row above the grid built for comparing.
 */
export default function TopTokens() {
  const { railRef, canScrollLeft, canScrollRight, scrollByPage } = useRailScroll()
  const { data, isLoading } = useLaunches({ limit: SHOWN, sort: 'new' })

  // The rail's own height while it loads, so the directory below is not pushed down when it arrives
  if (isLoading) {
    return (
      <section className={styles.top} aria-label="Recently launched" aria-busy="true">
        <header className={styles.top__header}>
          <h2 className={styles.top__title}>Recently launched</h2>
        </header>
        <div className={styles.top__rail}>
          {Array.from({ length: 4 }, (_, i) => (
            <Shimmer key={i} className={styles.top__skeleton} />
          ))}
        </div>
      </section>
    )
  }

  // No empty state: the directory below already says there are no coins yet
  if (!data?.length) return null

  const hasOverflow = canScrollLeft || canScrollRight

  return (
    <section className={styles.top} aria-labelledby="recent-launches-title">
      <header className={styles.top__header}>
        <h2 id="recent-launches-title" className={styles.top__title}>
          Recently launched
          <InfoHint label="About recently launched coins">The latest Hup coins across every launch chain, newest first.</InfoHint>
        </h2>

        {hasOverflow && (
          <div className={styles.top__arrows}>
            <button type="button" className={styles.top__arrow} aria-label="Scroll recently launched coins left" disabled={!canScrollLeft} onClick={() => scrollByPage(-1)}>
              <CaretLeftIcon size={16} weight="bold" aria-hidden="true" />
            </button>
            <button type="button" className={styles.top__arrow} aria-label="Scroll recently launched coins right" disabled={!canScrollRight} onClick={() => scrollByPage(1)}>
              <CaretRightIcon size={16} weight="bold" aria-hidden="true" />
            </button>
          </div>
        )}
      </header>

      <ul ref={railRef} className={styles.top__rail}>
        {data.map((launch) => (
          <TopTokenCard key={launch.token} launch={launch} />
        ))}
      </ul>
    </section>
  )
}
