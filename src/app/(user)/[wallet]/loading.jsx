import clsx from 'clsx'
import PostSkeletonGrid from '@/components/ui/PostSkeleton'
import styles from './loading.module.scss'

const TAB_COUNT = 3

/**
 * Instant route-level fallback for the profile page. Because this shell is
 * prefetched alongside the <Link>, navigation from the feed paints immediately
 * instead of waiting on the server render (profile fetch chain).
 *
 * Shaped like the page it stands in for: the identity block, the tab strip, then the same post
 * skeleton the home feed uses, long enough to fill a tall screen. Four flat blocks used to end
 * halfway down the page and then jump into a layout that looked nothing like them.
 */
export default function Loading() {
  return (
    <div className={styles.loading} aria-busy="true">
      <div className={clsx('__container', styles.loading__container)} data-width="small" aria-hidden="true">
        <div className={styles.loading__profile}>
          <div className={styles.loading__identity}>
            <div className={styles.loading__lines}>
              <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--name'])} />
              <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--handle'])} />
              <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--wallet'])} />
            </div>
            <span className={clsx('shimmer', styles.loading__avatar)} />
          </div>

          <div className={styles.loading__lines}>
            <span className={clsx('shimmer', styles.loading__bar)} />
            <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--short'])} />
          </div>

          <div className={styles.loading__stats}>
            <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--stat'])} />
            <span className={clsx('shimmer', styles.loading__bar, styles['loading__bar--stat'])} />
          </div>

          <div className={styles.loading__actions}>
            <span className={clsx('shimmer', styles.loading__button)} />
            <span className={clsx('shimmer', styles.loading__button)} />
          </div>
        </div>

        <div className={styles.loading__tabs}>
          {Array.from({ length: TAB_COUNT }).map((_, index) => (
            <span key={index} className={clsx('shimmer', styles.loading__bar, styles['loading__bar--tab'])} />
          ))}
        </div>

        <PostSkeletonGrid />
      </div>
    </div>
  )
}
