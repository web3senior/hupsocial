'use client'

import { useId } from 'react'
import clsx from 'clsx'
import { FunnelSimpleIcon } from '@phosphor-icons/react'
import NativePopover from '@/components/ui/NativePopover'
import styles from './StandingsFilters.module.scss'

/**
 * What the list is ranked by, on which network, and whether the reader's own row is pinned over it.
 * @param {Object} props
 * @param {Array<{value: string, label: string}>} props.sorts
 * @param {{sort: string, networkId: string, showMine: boolean}} props.filters
 * @param {(change: Object) => void} props.onChange Called with the fields that changed.
 * @param {Array<{id: number|string, name: string}>} props.networks
 * @param {number} props.active How many are set.
 * @param {boolean} props.canPin A wallet is connected.
 */
export default function StandingsFilters({ sorts, filters, onChange, onReset, networks, active, canPin }) {
  const id = useId()

  return (
    <NativePopover
      placement="bottom-end"
      className={styles.panel}
      trigger={
        <button type="button" className={clsx(styles.trigger, active > 0 && styles['trigger--active'])} aria-label={active > 0 ? `Filters, ${active} active` : 'Filters'}>
          <FunnelSimpleIcon size={16} weight="bold" aria-hidden="true" />
          Filters
        </button>
      }
    >
      <div className={styles.panel__body}>
        <label className={styles.panel__field} htmlFor={`${id}-sort`}>
          <span>Rank by</span>
          <select id={`${id}-sort`} value={filters.sort} onChange={(event) => onChange({ sort: event.target.value })}>
            {sorts.map(({ value, label }) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>

        <label className={styles.panel__field} htmlFor={`${id}-network`}>
          <span>Network</span>
          <select id={`${id}-network`} value={filters.networkId} onChange={(event) => onChange({ networkId: event.target.value })}>
            <option value="all">All networks</option>
            {networks.map((network) => (
              <option key={network.id} value={String(network.id)}>{network.name}</option>
            ))}
          </select>
        </label>

        <label className={styles.panel__check}>
          <input type="checkbox" checked={filters.showMine} disabled={!canPin} onChange={(event) => onChange({ showMine: event.target.checked })} />
          Show my position
        </label>
        {!canPin && <p className={styles.panel__hint}>Connect a wallet to pin your own row.</p>}

        {active > 0 && (
          <button type="button" className={styles.panel__reset} onClick={onReset}>
            Reset
          </button>
        )}
      </div>
    </NativePopover>
  )
}
