import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { LeaderboardSkeleton } from './_components/Leaderboard'
import styles from './page.module.scss'

/** The leaderboard's own shape while the route loads, so the page never arrives out of a blank shell. */
export default function Loading() {
  return (
    <>
      <PageTitle name="Leaderboard" />
      <div className={styles.page}>
        <div className={clsx('__container', styles.page__container)} data-width="large">
          <LeaderboardSkeleton />
        </div>
      </div>
    </>
  )
}
