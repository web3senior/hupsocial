'use client'

import { useId } from 'react'
import clsx from 'clsx'
import { ArrowClockwiseIcon, CaretDownIcon, CheckIcon, DotsThreeIcon } from '@phosphor-icons/react'
import NativePopover from '@/components/ui/NativePopover'
import ToggleSwitch from '@/components/ui/ToggleSwitch'
import { Spinner } from '@/components/Loading'
import styles from './ActivityHeader.module.scss'

/**
 * "Activity All ⌄ ··· ⋯", as Threads titles its columns: the heading and the filter read as one
 * phrase, and everything about how the stream behaves (auto-update, refresh, layout) folds into
 * the ⋯ menu so the row stays a title rather than a toolbar.
 */
export default function ActivityHeader({
  filters,
  filter,
  onFilterChange,
  views,
  view,
  onViewChange,
  autoUpdate,
  onAutoUpdateChange,
  onRefresh,
  isRefreshing,
}) {
  const autoUpdateId = useId()
  const current = filters.find((option) => option.value === filter) ?? filters[0]

  return (
    <div className={styles['activity-header']}>
      <div className={styles['activity-header__title']}>
        <h1 className={styles['activity-header__name']}>Activity</h1>

        <NativePopover
          placement="bottom-start"
          className={styles['activity-header__menu']}
          trigger={
            <button type="button" className={styles['activity-header__filter']} aria-haspopup="menu" aria-label={`Filter: ${current.label}`}>
              {current.label}
              <CaretDownIcon size={14} weight="bold" aria-hidden="true" />
            </button>
          }
        >
          {({ close }) => (
            <div className={styles['activity-header__list']} role="menu" aria-label="Activity filters">
              {filters.map((option) => {
                const isActive = option.value === filter
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={isActive}
                    className={clsx(styles['activity-header__item'], isActive && styles['activity-header__item--active'])}
                    onClick={() => {
                      onFilterChange(option.value)
                      close()
                    }}
                  >
                    <span>{option.label}</span>
                    {isActive && <CheckIcon size={18} weight="bold" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          )}
        </NativePopover>
      </div>

      <NativePopover
        placement="bottom-end"
        className={styles['activity-header__menu']}
        trigger={
          <button type="button" className={styles['activity-header__more']} aria-haspopup="menu" aria-label="Activity options">
            <DotsThreeIcon size={16} weight="bold" aria-hidden="true" />
          </button>
        }
      >
        {({ close }) => (
          <div className={styles['activity-header__list']} role="menu" aria-label="Activity options">
            <div className={styles['activity-header__item']}>
              <label htmlFor={autoUpdateId} className={styles['activity-header__label']}>
                Auto-update
              </label>
              <ToggleSwitch id={autoUpdateId} checked={autoUpdate} onChange={(event) => onAutoUpdateChange(event.target.checked)} />
            </div>

            <button
              type="button"
              role="menuitem"
              className={styles['activity-header__item']}
              onClick={onRefresh}
              disabled={isRefreshing}
            >
              <span>Refresh</span>
              {isRefreshing ? <Spinner size={18} color="currentColor" label="Refreshing" /> : <ArrowClockwiseIcon size={20} aria-hidden="true" />}
            </button>

            <div className={styles['activity-header__divider']} role="separator" />
            <p className={styles['activity-header__caption']}>Layout</p>

            {views.map((option) => {
              const isActive = option.value === view
              const Icon = option.icon
              return (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  className={clsx(styles['activity-header__item'], isActive && styles['activity-header__item--active'])}
                  onClick={() => {
                    onViewChange(option.value)
                    close()
                  }}
                >
                  <span className={styles['activity-header__with-icon']}>
                    <Icon size={18} aria-hidden="true" />
                    {option.label}
                  </span>
                  {isActive && <CheckIcon size={18} weight="bold" aria-hidden="true" />}
                </button>
              )
            })}

          </div>
        )}
      </NativePopover>
    </div>
  )
}
