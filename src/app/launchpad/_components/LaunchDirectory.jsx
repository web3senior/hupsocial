'use client'

import { useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import clsx from 'clsx'
import { CaretDownIcon, ChartBarIcon, CheckIcon, FireIcon, GlobeIcon, GridFourIcon, ListDashesIcon, SparkleIcon, HeartIcon } from '@phosphor-icons/react'
import InfoHint from '@/components/ui/InfoHint'
import NativePopover from '@/components/ui/NativePopover'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { Spinner } from '@/components/Loading'
import { LaunchResults } from '@/components/launchpad/LaunchGrid'
import FollowingLaunches from '@/components/launchpad/FollowingLaunches'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { LAUNCH_PAGE_SIZE, useLaunchPages } from '@/hooks/launchpad/useLaunches'
import styles from './LaunchDirectory.module.scss'

// The sorts lib/launches.js knows (LAUNCH_SORTS)
const SORTS = [
  { key: 'active', label: 'Trending', icon: FireIcon },
  { key: 'new', label: 'New', icon: SparkleIcon },
  { key: 'top', label: 'Top', icon: ChartBarIcon },
  { key: 'following', label: 'Following', icon: HeartIcon },
]

const DEFAULT_SORT = 'active'

export const ALL_CHAINS = 'all'

const CHAINS = [{ value: ALL_CHAINS, label: 'All chains' }, ...Object.values(LAUNCH_CHAINS).map((chain) => ({ value: chain.key, label: chain.name, iconUrl: chain.iconUrl }))]

/** The chain filter as a select: the current choice on the trigger, every chain in the panel. */
export function ChainSelect({ value, onChange }) {
  const popoverRef = useRef(null)
  const current = CHAINS.find((option) => option.value === value) ?? CHAINS[0]
  const mark = (option) => (option.iconUrl ? <img src={option.iconUrl} alt="" width={18} height={18} /> : <GlobeIcon size={18} aria-hidden="true" />)

  return (
    <NativePopover
      ref={popoverRef}
      placement="bottom-end"
      className={styles.select__panel}
      trigger={
        <button type="button" className={styles.select} aria-label={`Chain: ${current.label}`}>
          {mark(current)}
          <span>{current.label}</span>
          <CaretDownIcon size={14} weight="bold" aria-hidden="true" />
        </button>
      }
    >
      <ul className={styles.select__list} role="listbox" aria-label="Chain">
        {CHAINS.map((option) => {
          const active = option.value === value
          return (
            <li key={option.value} role="option" aria-selected={active}>
              <button
                type="button"
                className={clsx(styles.select__option, active && styles['select__option--active'])}
                onClick={() => {
                  onChange(option.value)
                  popoverRef.current?.close()
                }}
              >
                {mark(option)}
                <span>{option.label}</span>
                {active && <CheckIcon size={14} weight="bold" aria-hidden="true" />}
              </button>
            </li>
          )
        })}
      </ul>
    </NativePopover>
  )
}

const VIEWS = [
  { value: 'grid', label: 'Grid', icon: GridFourIcon },
  { value: 'list', label: 'List', icon: ListDashesIcon },
]

/**
 * Launch Directory
 * Every coin on Hup: the sorts are tabs on the left, the chain filter and the
 * layout on the right. Grid for recognising a coin, list for comparing them.
 */
export default function LaunchDirectory() {
  // The URL holds the three choices, so Back from a coin returns to the same list and a filtered
  // directory can be shared. Anything unrecognised reads as the default.
  const searchParams = useSearchParams()
  const sortParam = searchParams.get('sort')
  const chainParam = searchParams.get('chain')
  const sort = SORTS.some((option) => option.key === sortParam) ? sortParam : DEFAULT_SORT
  const chain = LAUNCH_CHAINS[chainParam] ? chainParam : ALL_CHAINS
  const view = searchParams.get('view') === 'list' ? 'list' : 'grid'
  const following = sort === 'following'

  // replaceState, not push: a filter is not a stop the back button should make on the way out.
  // Next tracks it for useSearchParams, so the values above follow without a server round trip.
  const setParam = (key, value, fallback) => {
    const params = new URLSearchParams(searchParams.toString())
    if (value === fallback) params.delete(key)
    else params.set(key, value)
    const query = params.toString()
    window.history.replaceState(null, '', query ? `${window.location.pathname}?${query}` : window.location.pathname)
  }
  const setSort = (value) => setParam('sort', value, DEFAULT_SORT)
  const setChain = (value) => setParam('chain', value, ALL_CHAINS)
  const setView = (value) => setParam('view', value, 'grid')

  const chainKey = chain === ALL_CHAINS ? undefined : chain
  const { launches, error, isLoading, isStale, isLoadingMore, hasMore, loadMore, retry } = useLaunchPages({ sort, chain: chainKey, enabled: !following })

  return (
    <section className={styles.directory} aria-labelledby="all-launches-title">
      <h2 id="all-launches-title" className={styles.directory__title}>
        All launches
        <InfoHint label="all launches">
          Every coin launched on Hup. Trending combines recorded 24-hour volume, unique traders and hours with activity. New orders by launch time; Top by trade count.
        </InfoHint>
      </h2>

      <div className={styles.directory__toolbar}>
        {/* Toggle buttons, not tabs: they re-order one list rather than switch between panels */}
        <div className={styles.directory__sorts} role="group" aria-label="Sort coins">
          {SORTS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              aria-pressed={sort === key}
              className={clsx(styles.directory__sort, sort === key && styles['directory__sort--active'])}
              onClick={() => setSort(key)}
            >
              <Icon size={16} weight={sort === key ? 'fill' : 'regular'} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        <div className={styles.directory__tools}>
          <ChainSelect value={chain} onChange={setChain} />
          <SegmentedControl options={VIEWS} value={view} onChange={setView} label="Layout" size="sm" iconOnly className={styles.directory__view} />
        </div>
      </div>

      {following ? (
        <FollowingLaunches key={chain} chain={chainKey} view={view} />
      ) : (
        <>
          {/* The last list stays up, dimmed, while the next sort or chain loads */}
          <div className={clsx(styles.directory__results, isStale && styles['directory__results--stale'])} aria-busy={isStale}>
            <LaunchResults data={launches} error={error} isLoading={isLoading} limit={LAUNCH_PAGE_SIZE} chain={chainKey} view={view} onRetry={retry} />
          </div>

          {hasMore && !error && (
            <button type="button" className={styles.directory__more} disabled={isLoadingMore || isStale} onClick={loadMore}>
              {isLoadingMore ? (
                <>
                  <Spinner size={16} label="Loading more coins" /> Loading
                </>
              ) : (
                'Show more'
              )}
            </button>
          )}
        </>
      )}
    </section>
  )
}
