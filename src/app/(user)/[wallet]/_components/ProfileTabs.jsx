'use client'

import { forwardRef, useEffect, useRef } from 'react'
import clsx from 'clsx'
import useRailScroll from '@/hooks/useRailScroll'
import { useScrollDim } from '@/hooks/useScrollDim'
import styles from './ProfileTabs.module.scss'

const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

export const tabId = (id) => `profile-tab-${id}`

/**
 * The profile's row of tabs. It stays at the top while the posts scroll, taking the place of the app's
 * header on a phone while that is out of the way. Arrow keys walk along it and Enter opens: opening one
 * fetches what is in it, which nobody walking past has asked for.
 *
 * It listens to the scrolling itself, so that turning round halfway draws this row again and not the
 * whole feed under it.
 * @param {Object} props
 * @param {{ id: string, label: string, count?: number, narrowOnly?: boolean }[]} props.tabs `narrowOnly`: not
 *   for windows with room beside the posts, which a page straight from the server cannot know yet.
 * @param {string} props.active
 * @param {(id: string) => void} props.onOpen
 */
const ProfileTabs = forwardRef(function ProfileTabs({ tabs, active, onOpen }, ref) {
  const isHeaderAway = useScrollDim()
  const rail = useRef(null)
  const { canScrollLeft, canScrollRight } = useRailScroll(rail, [tabs.length, tabs.reduce((sum, { count = 0 }) => sum + count, 0)])

  // The open tab stands in the middle when the row runs past the edge, so both neighbours are in reach
  useEffect(() => {
    const row = rail.current
    const tab = row?.querySelector('[aria-selected="true"]')
    if (tab) row.scrollTo({ left: tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' })
  }, [active])

  const walk = (event) => {
    const all = [...event.currentTarget.children]
    const at = all.indexOf(document.activeElement)
    const steps = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }
    if (at < 0 || !(event.key in steps)) return
    event.preventDefault()
    all[(steps[event.key] + all.length) % all.length].focus()
  }

  return (
    <div ref={ref} className={clsx(styles.tabs, isHeaderAway && styles['tabs--up'])}>
      <div
        ref={rail}
        role="tablist"
        aria-label="Profile sections"
        className={clsx(styles.tabs__row, canScrollLeft && styles['tabs__row--more-before'], canScrollRight && styles['tabs__row--more-after'])}
        onKeyDown={walk}
      >
        {tabs.map(({ id, label, count, narrowOnly }) => (
          <button
            key={id}
            id={tabId(id)}
            type="button"
            role="tab"
            className={clsx(styles.tabs__tab, narrowOnly && styles['tabs__tab--narrow-only'])}
            aria-selected={id === active}
            tabIndex={id === active ? 0 : -1}
            onClick={() => onOpen(id)}
          >
            {label}
            {count > 0 && <span className={styles.tabs__count}>{compactNumber.format(count)}</span>}
          </button>
        ))}
      </div>
    </div>
  )
})

export default ProfileTabs
