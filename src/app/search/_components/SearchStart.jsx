'use client'

import { ClockCounterClockwiseIcon, MagnifyingGlassIcon, XIcon } from '@phosphor-icons/react'
import WhoToFollow from '@/components/home/WhoToFollow'
import EmptyState from '@/components/ui/EmptyState'
import useRecentSearches, { clearRecentSearches, removeRecentSearch } from '@/hooks/useRecentSearches'
import styles from '../page.module.scss'

/**
 * /search before anything is searched: what this browser looked for lately, and people to follow.
 * @param {Object} props
 * @param {(query: string) => void} props.onPick Called with a recent search to run again.
 */
export default function SearchStart({ onPick }) {
  const recent = useRecentSearches()

  return (
    <div className={styles.start}>
      {recent.length > 0 ? (
        <section className={styles.section} aria-label="Recent searches">
          <header className={styles.section__header}>
            <h2 className={styles.section__title}>Recent</h2>
            <button type="button" className={styles.section__action} onClick={clearRecentSearches}>
              Clear
            </button>
          </header>
          <ul className={styles.rows}>
            {recent.map((item) => (
              <li key={item} className={styles.row}>
                <button type="button" className={styles.row__main} onClick={() => onPick(item)}>
                  <ClockCounterClockwiseIcon size={20} className={styles.row__icon} aria-hidden="true" />
                  <span className={styles.row__label}>{item}</span>
                </button>
                <button type="button" className={styles.row__remove} aria-label={`Remove “${item}” from recent searches`} onClick={() => removeRecentSearch(item)}>
                  <XIcon size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <EmptyState align="center" size="lg" icon={MagnifyingGlassIcon} className={styles.empty}>
          Find posts by what they say, people by name, handle or ENS, and communities by what they are about.
        </EmptyState>
      )}

      <WhoToFollow />
    </div>
  )
}
