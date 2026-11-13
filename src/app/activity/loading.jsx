import PageTitle from '@/components/PageTitle'
import ActivitySkeleton from './_components/ActivitySkeleton'
import styles from './page.module.scss'

/**
 * The activity page's own shape while the route loads, the same placeholder the stream shows on
 * its first fetch, so the route swap and the data arrival never jump between two different looks.
 */
export default function Loading() {
  return (
    <>
      <PageTitle name="Activity" />
      <div className={styles.page} aria-busy="true">
        <div className={`__container ${styles.page__container}`} data-width="small">
          <ActivitySkeleton />
        </div>
      </div>
    </>
  )
}
