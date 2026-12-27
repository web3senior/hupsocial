'use client'

import { useId, useState } from 'react'
import useSWR from 'swr'
import useSWRInfinite from 'swr/infinite'
import clsx from 'clsx'
import { useConnection } from 'wagmi'
import { Rise } from 'cube-motion/react'
import { CaretDownIcon } from '@phosphor-icons/react'
import AchievementMarks from '@/components/achievements/AchievementMarks'
import { Spinner } from '@/components/Loading'
import Profile from '@/components/Profile'
import EmptyState from '@/components/ui/EmptyState'
import FeedError from '@/components/ui/FeedError'
import { useClientMounted } from '@/hooks/useClientMount'
import { sameAddress } from '@/lib/address'
import HowPointsAddUp from './HowPointsAddUp'
import RankChange from './RankChange'
import ScoreParts from './ScoreParts'
import StandingsFilters from './StandingsFilters'
import { MAIN_SORT, SORTS, fetchStanding, fetchStandings, formatNumber, formatWorth, rowFallback, standingsUrl } from './ranking'
import styles from './Standings.module.scss'

// Rows from here on skip rendering while offscreen; a few pages of "Show more" is a long list
const DEFERRED_RENDER_FROM_INDEX = 10
// Placeholder rows while the first page loads: enough to fill a tall screen
const SKELETON_ROWS = 10
const MARKS_SHOWN = 5
const NBSP = '\u00a0'
const NO_FILTERS = { sort: MAIN_SORT.value, networkId: 'all', showMine: false }

/**
 * Everyone ranked, twenty wallets at a time. Each row says who, what they have earned, how many
 * points, and how the rank moved in a week; pressing the points shows where they come from.
 * @param {Object} props
 * @param {Array<{id: number|string, name: string}>} props.networks The networks Hup runs on.
 */
export default function Standings({ networks }) {
  // The server never knows the wallet, so the first browser render must not either
  const connection = useConnection()
  const mounted = useClientMounted()
  const address = mounted ? connection.address : undefined
  const [filters, setFilters] = useState(NO_FILTERS)

  const { sort, networkId } = filters
  const showMine = filters.showMine && Boolean(address)
  const order = SORTS.find((option) => option.value === sort) ?? MAIN_SORT
  const isMain = order === MAIN_SORT
  const networkName = networks.find((network) => String(network.id) === networkId)?.name
  const active = Number(!isMain) + Number(networkId !== 'all') + Number(showMine)

  const getKey = (index, previous) => (previous && !previous.nextPage ? null : standingsUrl({ sort, networkId, page: index + 1 }))
  const { data, error, isLoading, isValidating, size, setSize, mutate } = useSWRInfinite(getKey, fetchStandings, { revalidateFirstPage: false })
  // Your own row in the order being read, pinned above the list
  const { data: mine } = useSWR(showMine ? standingsUrl({ sort, networkId, wallet: address }) : null, fetchStanding)

  const rows = data?.flatMap((page) => page.data ?? []) ?? []
  const meta = data?.[0]?.meta
  const hasMore = Boolean(data?.at(-1)?.nextPage)

  const orderWords = [!isMain && `by ${order.label.toLowerCase()}`, networkName && `on ${networkName}`].filter(Boolean).join(' ')
  const rowProps = { order, isMain, comparedTo: meta?.compared_to }

  return (
    <section className={styles.standings} aria-label="Standings">
      <header className={styles.standings__header}>
        <div>
          <Heading>{orderWords ? orderWords[0].toUpperCase() + orderWords.slice(1) : 'Standings'}</Heading>
          {/* An empty line keeps its height until the number arrives */}
          <p className={styles.standings__summary}>{meta ? `${formatNumber(meta.total)} ranked` : NBSP}</p>
        </div>
        <StandingsFilters
          sorts={SORTS}
          filters={filters}
          onChange={(change) => setFilters((current) => ({ ...current, ...change }))}
          onReset={() => setFilters(NO_FILTERS)}
          networks={networks}
          active={active}
          canPin={Boolean(address)}
        />
        {/* The list reorders without a page change; this is how a screen reader hears of it */}
        <p role="status" className={styles.standings__status}>
          {active > 0 ? `Standings, ${orderWords || 'your position pinned'}` : ''}
        </p>
      </header>

      {showMine && mine && (
        mine.row ? (
          <ol className={clsx(styles.board, styles['board--pinned'])} aria-label="Your position">
            <StandingRow row={mine.row} isMine {...rowProps} />
          </ol>
        ) : (
          <p className={styles.standings__note}>You are not ranked in this order yet.</p>
        )
      )}

      {error && !rows.length ? (
        <FeedError message="The standings didn’t load." onRetry={() => mutate()} isRetrying={isValidating} />
      ) : isLoading ? (
        <StandingsSkeleton />
      ) : rows.length === 0 ? (
        <EmptyState size="lg" align="center">Nobody is ranked here yet. Post, like or comment to be the first.</EmptyState>
      ) : (
        <ol className={styles.board}>
          {rows.map((row, index) => (
            <StandingRow
              key={row.wallet_address}
              row={row}
              isMine={sameAddress(row.wallet_address, address)}
              isDeferred={index >= DEFERRED_RENDER_FROM_INDEX}
              {...rowProps}
            />
          ))}
        </ol>
      )}

      {hasMore && (
        <button type="button" className={styles.standings__more} disabled={isValidating} onClick={() => setSize(size + 1)}>
          {isValidating ? <Spinner size={16} color="currentColor" label="Loading more" /> : 'Show more'}
        </button>
      )}
    </section>
  )
}

/** The list's name, with how its points add up one press away. */
function Heading({ children }) {
  return (
    <div className={styles.standings__heading}>
      <h2>{children}</h2>
      <HowPointsAddUp />
    </div>
  )
}

/**
 * One ranked wallet. The number is its place in the order being read; medals belong to the ranking
 * itself, so they only show there.
 */
function StandingRow({ row, order, isMain, isMine = false, isDeferred = false, comparedTo }) {
  const [open, setOpen] = useState(false)
  const partsId = useId()
  const place = row.rank

  return (
    <Rise as="li" className={clsx(styles.row, isMine && styles['row--mine'], isDeferred && styles['row--deferred'])}>
      <div className={styles.row__place} data-medal={isMain && place <= 3 ? place : undefined}>
        <span className={styles.row__words}>Rank </span>
        <span className={styles.row__number}>{formatNumber(place)}</span>
        <RankChange place={place} previous={row.previous_rank} comparedTo={comparedTo} />
      </div>

      <Profile creator={row.wallet_address} variant="fullWithoutTime" fallback={rowFallback(row)} tag={isMine ? 'You' : null} className={styles.row__who} />

      <AchievementMarks held={row.achievements} max={MARKS_SHOWN} className={styles.row__marks} />

      <button type="button" className={styles.row__worth} aria-expanded={open} aria-controls={open ? partsId : undefined} title="Where the points come from" onClick={() => setOpen(!open)}>
        {formatWorth(row[order.field])}
        <span className={styles.row__words}> {order.label.toLowerCase()}, see where the points come from</span>
        <CaretDownIcon size={12} weight="bold" aria-hidden="true" />
      </button>

      {open && (
        <div id={partsId} className={styles.row__parts}>
          {/* Read by something else, the list has not said yet what the parts add up to */}
          {!isMain && <p>{MAIN_SORT.label} {formatNumber(row[MAIN_SORT.field])}</p>}
          <ScoreParts row={row} />
        </div>
      )}
    </Rise>
  )
}

// Name widths cycled through the placeholder rows, so they don't read as one shape stamped down
const SKELETON_NAME_WIDTHS = ['9rem', '7rem', '11rem', '8rem', '10rem']

/** The whole section's shape, while the route loads. */
export function StandingsPlaceholder() {
  return (
    <section className={styles.standings} aria-label="Standings">
      <header className={styles.standings__header}>
        <div>
          <Heading>Standings</Heading>
          <p className={styles.standings__summary}>{NBSP}</p>
        </div>
      </header>
      <StandingsSkeleton />
    </section>
  )
}

/** Placeholder rows on the real row grid, so nothing moves when the first page lands. */
function StandingsSkeleton() {
  return (
    <div className={styles.board} aria-hidden="true">
      {Array.from({ length: SKELETON_ROWS }).map((_, index) => (
        <div key={index} className={clsx(styles.row, styles['row--skeleton'])}>
          <span className={clsx(styles.row__place, styles.row__shimmer)} />
          <div className={clsx(styles.row__who, styles['row__who--shape'])}>
            <span className={clsx(styles.row__shimmer, styles['row__shimmer--picture'])} />
            <span className={styles.row__shimmer} style={{ width: SKELETON_NAME_WIDTHS[index % SKELETON_NAME_WIDTHS.length] }} />
          </div>
          <span className={clsx(styles.row__worth, styles.row__shimmer)} />
        </div>
      ))}
    </div>
  )
}
