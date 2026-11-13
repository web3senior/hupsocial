import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { BoardSkeleton } from './_components/SeasonBoard'
import pageStyles from './page.module.scss'
import styles from './loading.module.scss'

// The summary strip's nine counters (eight stats and Networks)
const STAT_COUNT = 9

/**
 * The leaderboard's own shape while the route loads: the counter strip, then the standings. The
 * shared route spinner stood in for it before, so the page arrived all at once from a blank shell.
 */
export default function Loading() {
  return (
    <>
      <PageTitle name="Leaderboard" />
      <div className={pageStyles.page} aria-busy="true">
        <div className={clsx('__container', pageStyles.page__container)} data-width="xlarge" aria-hidden="true">
          <div className={pageStyles.summary}>
            {Array.from({ length: STAT_COUNT }).map((_, index) => (
              <div key={index} className={pageStyles.statCard}>
                <span className={clsx('shimmer', styles.loading__label)} />
                <span className={clsx('shimmer', styles.loading__value)} />
                <span className={clsx('shimmer', styles.loading__delta)} />
              </div>
            ))}
          </div>

          <div className={styles.loading__toolbar}>
            <span className={clsx('shimmer', styles.loading__heading)} />
            <span className={clsx('shimmer', styles.loading__filter)} />
          </div>

          <BoardSkeleton />
        </div>
      </div>
    </>
  )
}
