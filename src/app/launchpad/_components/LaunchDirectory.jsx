'use client'

import { useRef, useState } from 'react'
import clsx from 'clsx'
import { CaretDownIcon, ChartBarIcon, CheckIcon, FireIcon, GlobeIcon, GridFourIcon, ListDashesIcon, SparkleIcon, HeartIcon } from '@phosphor-icons/react'
import InfoHint from '@/components/ui/InfoHint'
import NativePopover from '@/components/ui/NativePopover'
import SegmentedControl from '@/components/ui/SegmentedControl'
import LaunchGrid from '@/components/launchpad/LaunchGrid'
import FollowingLaunches from '@/components/launchpad/FollowingLaunches'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import styles from './LaunchDirectory.module.scss'

// The sorts lib/launches.js knows (LAUNCH_SORTS)
const SORTS = [
  { key: 'active', label: 'Trending', icon: FireIcon },
  { key: 'new', label: 'New', icon: SparkleIcon },
  { key: 'top', label: 'Top', icon: ChartBarIcon },
  { key: 'following', label: 'Following', icon: HeartIcon },
]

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
  const [sort, setSort] = useState('active')
  const [chain, setChain] = useState(ALL_CHAINS)
  const [view, setView] = useState('grid')

  return (
    <section className={styles.directory} aria-labelledby="all-launches-title">
      <h2 id="all-launches-title" className={styles.directory__title}>
        All launches
        <InfoHint label="all launches">
          Every coin launched on Hup. Trending combines recorded 24-hour volume, unique traders and hours with activity. New orders by launch time; Top by trade count.
        </InfoHint>
      </h2>

      <div className={styles.directory__toolbar}>
        <div className={styles.directory__sorts} role="tablist" aria-label="Sort coins">
          {SORTS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={sort === key}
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

      {sort === 'following' ? <FollowingLaunches key={chain} chain={chain === ALL_CHAINS ? undefined : chain} view={view} /> : <LaunchGrid limit={48} sort={sort} chain={chain === ALL_CHAINS ? undefined : chain} view={view} />}
    </section>
  )
}
