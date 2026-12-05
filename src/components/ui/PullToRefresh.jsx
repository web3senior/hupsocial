'use client'

import clsx from 'clsx'
import { RefreshSpinner } from '@/components/Loading'
import styles from './PullToRefresh.module.scss'

/**
 * The slot that opens above a list as it is pulled down (see hooks/usePullToRefresh). It sits in
 * the flow, so the content below follows the finger; the loader fades in, grows and turns with the
 * pull, and keeps crawling at rest height while the refresh runs. Snaps back with a transition only once the finger lifts —
 * mid-drag it tracks the touch exactly.
 *
 * @param {Object} props
 * @param {number} props.pull Offset in px.
 * @param {number} props.progress Share of the refresh threshold reached, 0–1.
 * @param {boolean} props.isDragging
 * @param {boolean} props.isRefreshing
 * @param {string} [props.label] Announced while the refresh runs.
 */
export default function PullToRefresh({ pull, progress, isDragging, isRefreshing, label = 'Refreshing' }) {
  return (
    <div
      className={clsx(styles.pull, isDragging && styles['pull--dragging'])}
      style={{ '--pull': `${pull}px`, '--progress': isRefreshing ? 1 : progress }}
      // Silent while it is only a gesture; the spinner's status is announced once it refreshes
      aria-hidden={!isRefreshing}
    >
      <div className={styles.pull__indicator}>
        {/* Crawls whenever the slot is open — a paused snake freezes on a near-empty frame — and
            rests while the slot is shut, so a closed indicator costs no animation work */}
        <RefreshSpinner size={30} playing={isRefreshing || pull > 0} label={label} />
      </div>
    </div>
  )
}
