'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { CaretDownIcon, CheckIcon, SealCheckIcon } from '@phosphor-icons/react'
import NativePopover from '@/components/ui/NativePopover'
import Shimmer from '@/components/ui/Shimmer'
import { useClientMounted } from '@/hooks/useClientMount'
import { dayKey, zoneClock } from '@/lib/insights/insightsMath'
import { INSIGHTS_PERIODS, findInsightsPeriod, isPremiumPeriod } from '@/lib/insights/periods'
import { localTimeZone } from '@/lib/scheduledPosts'
import { formatSpan } from './format'
import styles from './InsightsHeader.module.scss'

/** Each period's dates, ending today where the reader is. */
function readSpans() {
  const { day } = zoneClock(localTimeZone())(Date.now() / 1000)
  return new Map(INSIGHTS_PERIODS.map(({ value, days }) => [value, formatSpan(dayKey(day - days + 1), dayKey(day))]))
}

const Title = ({ children }) => (
  <div className={styles.header}>
    <h1 className={styles.header__name}>Insights</h1>
    {children}
  </div>
)

/**
 * "Insights Last 30 days ⌄": the title and the period read as one phrase, the way Activity heads
 * its stream. A period that needs Premium leads to it instead of doing nothing.
 * @param {Object} props
 * @param {string|null} [props.period] The chosen period's name. Without one it is only the title,
 *   for when there is nothing to look back on yet.
 * @param {Function} props.onPeriodChange Called with a period's name.
 * @param {boolean} props.isPremium Whether the long periods are open to this account.
 * @param {boolean} [props.isLoading] Holds the period's place while the page itself is on its way.
 */
export default function InsightsHeader({ period, onPeriodChange, isPremium, isLoading = false }) {
  // Only once in the browser: the server knows neither the reader's day nor their language
  const mounted = useClientMounted()
  const spans = useMemo(() => (mounted ? readSpans() : null), [mounted])
  const current = findInsightsPeriod(period)
  if (!period) return <Title>{isLoading && <Shimmer className={styles.header__loading} />}</Title>

  return (
    <Title>
      <NativePopover
        placement="bottom-start"
        className={styles.header__menu}
        trigger={
          <button type="button" className={styles.header__period} aria-haspopup="menu" aria-label={`Period: last ${current.name}`}>
            Last {current.name}
            <CaretDownIcon size={14} weight="bold" aria-hidden="true" />
          </button>
        }
      >
        {({ close }) => (
          <div className={styles.header__list} role="menu" aria-label="Period">
            {INSIGHTS_PERIODS.map((option) => {
              const isActive = option.value === current.value
              const text = (
                <span className={styles.header__option}>
                  Last {option.name}
                  <span className={styles.header__span}>{spans?.get(option.value)}</span>
                </span>
              )

              if (isPremiumPeriod(option) && !isPremium) {
                return (
                  <Link key={option.value} href="/premium" role="menuitem" className={styles.header__item} onClick={close}>
                    {text}
                    <span className={styles.header__premium}>
                      <SealCheckIcon size={16} weight="fill" aria-hidden="true" />
                      Premium
                    </span>
                  </Link>
                )
              }

              return (
                <button
                  key={option.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  className={clsx(styles.header__item, isActive && styles['header__item--active'])}
                  onClick={() => {
                    onPeriodChange(option.value)
                    close()
                  }}
                >
                  {text}
                  {isActive && <CheckIcon size={18} weight="bold" aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        )}
      </NativePopover>
    </Title>
  )
}
