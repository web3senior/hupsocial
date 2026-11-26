// PostSkeleton.jsx
import clsx from 'clsx'
import styles from './PostSkeleton.module.scss'

// Each variant is a name and handle width, its body lines and whether it carries a media block,
// so a feed of skeletons mixes short posts, longer ones and the odd image instead of one shape
const VARIANTS = [
  { name: '22%', handle: '15%', lines: ['100%', '92%'] },
  { name: '22%', handle: '15%', lines: ['100%'], media: true },
  { name: '22%', handle: '15%', lines: ['100%', '92%', '60%'] },
  { name: '18%', handle: '12%', lines: ['84%'] },
  { name: '24%', handle: '14%', lines: ['100%', '70%'], media: true },
  { name: '20%', handle: '16%', lines: ['100%', '96%', '48%'] },
]
const ACTION_COUNT = 4

/**
 * Placeholder for a single timeline row: avatar, name, handle and time, one to three body lines,
 * an optional media block and the action row (four counters, then bookmark and share). Shared by
 * every feed (For you, Following, Trending, Status, profile tabs) so they all shimmer the same
 * shape while a first page is in flight — and so the shape is already in the bundle when a cached
 * shell boots with no network.
 */
export const PostSkeleton = ({ variant = 0, divided = false }) => {
  const { name, handle, lines, media } = VARIANTS[variant % VARIANTS.length]

  return (
    <div className={clsx(styles['post-skeleton'], divided && styles['post-skeleton--divided'])}>
      <div className={clsx('shimmer', styles['post-skeleton__avatar'])} />

      <div className={styles['post-skeleton__main']}>
        <div className={styles['post-skeleton__header']}>
          <div className={clsx('shimmer', styles['post-skeleton__bar'], styles['post-skeleton__bar--name'])} style={{ width: name }} />
          <div className={clsx('shimmer', styles['post-skeleton__bar'])} style={{ width: handle }} />
          <div className={clsx('shimmer', styles['post-skeleton__bar'], styles['post-skeleton__bar--time'])} />
        </div>

        <div className={styles['post-skeleton__body']}>
          {lines.map((width, j) => (
            <div key={j} className={clsx('shimmer', styles['post-skeleton__bar'])} style={{ width }} />
          ))}
        </div>

        {media && <div className={clsx('shimmer', styles['post-skeleton__media'])} />}

        <div className={styles['post-skeleton__actions']}>
          {Array.from({ length: ACTION_COUNT }).map((_, j) => (
            <div key={j} className={styles['post-skeleton__action-cell']}>
              <div className={clsx('shimmer', styles['post-skeleton__action'])} />
            </div>
          ))}
          <div className={styles['post-skeleton__trailing']}>
            <div className={clsx('shimmer', styles['post-skeleton__icon'])} />
            <div className={clsx('shimmer', styles['post-skeleton__icon'])} />
          </div>
        </div>
      </div>
    </div>
  )
}

export default function PostSkeletonGrid({ count = 14 }) {
  return (
    <div className={clsx(styles['post-skeleton-grid'], 'mb-10')} aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <PostSkeleton key={i} variant={i} />
      ))}
    </div>
  )
}
