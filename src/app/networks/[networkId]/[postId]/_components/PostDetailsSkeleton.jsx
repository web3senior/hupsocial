import clsx from 'clsx'
import CommentSkeletonList from '@/components/ui/CommentSkeleton'
import styles from './PostDetailsSkeleton.module.scss'

/**
 * The post page before its post is known (direct URL, refresh, nothing in the post store): the
 * open post, the sort row, the reply capsule and the replies, each where the real one lands.
 * Shared by the route's loading boundary and PostDetails so the Suspense swap doesn't redraw it.
 */
export default function PostDetailsSkeleton() {
  return (
    <div className={styles['post-skeleton']} aria-hidden="true">
      <div className={styles['post-skeleton__post']}>
        <div className={styles['post-skeleton__byline']}>
          <div className={clsx(styles['post-skeleton__avatar'], 'shimmer')} />
          <div className={clsx(styles['post-skeleton__name'], 'shimmer')} />
          <div className={clsx(styles['post-skeleton__chip'], 'shimmer')} />
          <div className={clsx(styles['post-skeleton__options'], 'shimmer')} />
        </div>
        {['100%', '100%', '70%'].map((width, i) => (
          <div key={i} className={clsx(styles['post-skeleton__line'], 'shimmer')} style={{ width }} />
        ))}
        <div className={styles['post-skeleton__actions']}>
          {[48, 48, 48, 48].map((width, i) => (
            <div key={i} className={clsx(styles['post-skeleton__action'], 'shimmer')} style={{ width }} />
          ))}
        </div>
      </div>

      <div className={styles['post-skeleton__bar']}>
        <div className={clsx(styles['post-skeleton__sort'], 'shimmer')} />
        <div className={clsx(styles['post-skeleton__activity'], 'shimmer')} />
      </div>

      <div className={styles['post-skeleton__reply']}>
        <div className={clsx(styles['post-skeleton__capsule'], 'shimmer')} />
      </div>

      <CommentSkeletonList />
    </div>
  )
}
