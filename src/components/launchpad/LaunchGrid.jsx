'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { PlanetIcon } from '@phosphor-icons/react'
import EmptyState from '@/components/ui/EmptyState'
import CoinProfile from '@/components/launchpad/CoinProfile'
import LaunchCard, { LaunchArt, LaunchChains, LaunchPairs, LaunchSparkline, formatTokenUsd, useLaunchUsd } from '@/components/launchpad/LaunchCard'
import { useLaunches } from '@/hooks/launchpad/useLaunches'
import { formatCount } from '@/lib/launchpad/format'
import { metricUsd } from '@/lib/launchpad/metrics'
import styles from './LaunchGrid.module.scss'

/** One list row: the coin and its creator, where it lives, the week's graph and its figures. */
function LaunchRow({ launch }) {
  const router = useRouter()
  const { cap, price, volume } = useLaunchUsd(launch)
  const href = `/launchpad/${launch.token}`
  return (
    // The name is the row's link; a click anywhere else on the row follows it too
    <tr className={styles.table__row} onClick={(event) => !event.target.closest('a') && router.push(href)}>
      <td className={styles.table__token}>
        <span className={styles.table__coin}>
          <LaunchArt launch={launch} className={styles.table__art} />
          <span className={styles.table__heading}>
            <Link href={href} className={styles.table__name}>
              <strong>{launch.name}</strong>
              <span>{launch.symbol}</span>
            </Link>
            <CoinProfile address={launch.creator} size={16} className={styles.table__creator} />
          </span>
        </span>
      </td>
      <td>
        <LaunchChains chains={launch.chains} className={styles.table__stack} />
      </td>
      <td className={styles.table__muted}>
        <LaunchPairs launch={launch} className={styles.table__pairs} />
      </td>
      <td className={styles.table__graph}>
        <LaunchSparkline launch={launch} height={36} />
      </td>
      <td className={styles.table__figure}>{formatTokenUsd(price)}</td>
      <td className={styles.table__figure}>{metricUsd(volume)}</td>
      <td className={styles.table__figure}>{formatCount(launch.traders24h)}</td>
      <td className={styles.table__cap}>{metricUsd(cap)}</td>
    </tr>
  )
}

/** The list view: the cards' figures, in columns for comparing. */
function LaunchTable({ launches }) {
  return (
    <div className={styles.table__wrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th scope="col" className={styles.table__token}>Token</th>
            <th scope="col" className={styles.table__chains}>Chains</th>
            <th scope="col" className={styles.table__pair}>Pair</th>
            <th scope="col" className={styles.table__graph}>Graph</th>
            <th scope="col" className={styles.table__figure}>Price</th>
            <th scope="col" className={styles.table__figure}>Vol 24h</th>
            <th scope="col" className={styles.table__figure}>Traders 24h</th>
            <th scope="col" className={styles.table__cap}>Market cap</th>
          </tr>
        </thead>
        <tbody>
          {launches.map((launch) => (
            <LaunchRow key={launch.token} launch={launch} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Launches from the coin tables, with a skeleton while they load.
 * @param {Object} props
 * @param {number} [props.limit=24]
 * @param {'new'|'top'|'active'} [props.sort='new']
 * @param {string} [props.chain] A LAUNCH_CHAINS key: only coins live there.
 * @param {'grid'|'list'} [props.view='grid']
 */
export default function LaunchGrid({ limit = 24, sort = 'new', chain, creator, view = 'grid' }) {
  const { data, error, isLoading } = useLaunches({ limit, sort, chain, creator })
  return <LaunchResults data={data} error={error} isLoading={isLoading} limit={limit} chain={chain} creator={creator} view={view} />
}

/** `onRetry`, when given, puts a Try again button beside the failure. */
export function LaunchResults({ data, error, isLoading, limit = 24, chain, creator, view = 'grid', following = false, onRetry }) {
  if (isLoading) {
    return (
      <div className={styles.grid} aria-busy="true">
        {Array.from({ length: Math.min(limit, 6) }, (_, i) => (
          <div key={i} className={`${styles.grid__skeleton} shimmer`} />
        ))}
      </div>
    )
  }

  if (error) {
    return (
      <EmptyState
        icon={PlanetIcon}
        action={
          onRetry && (
            <button type="button" className={styles.grid__cta} onClick={onRetry}>
              Try again
            </button>
          )
        }
      >
        Coins could not be loaded right now.
      </EmptyState>
    )
  }

  if (!data?.length) {
    return (
      <EmptyState
        icon={PlanetIcon}
        action={
          !creator && !following && <Link href="/launchpad/launch" className={styles.grid__cta}>
            Launch the first one
          </Link>
        }
      >
        {following ? 'No followed coins here yet. Open a coin and follow it to save it to your account.' : creator ? 'No launches yet.' : chain ? 'No coins live on this chain yet.' : 'No coins yet.'}
      </EmptyState>
    )
  }

  if (view === 'list') return <LaunchTable launches={data} />

  return (
    <div className={styles.grid}>
      {data.map((launch) => (
        <LaunchCard key={launch.token} launch={launch} />
      ))}
    </div>
  )
}
