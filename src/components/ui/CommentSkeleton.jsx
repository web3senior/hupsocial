// CommentSkeleton.jsx
import clsx from 'clsx'
import styles from './CommentSkeleton.module.scss'

/**
 * Placeholder for a single reply row, drawn the way Threads shimmers a thread: avatar, name with
 * a short time chip, the options dot on the right, then the body lines beside the picture. Uses
 * the same gutters as a real `.post` so the swap from skeleton to thread doesn't jump, and is
 * shared between Comments and the post route's loading boundary so both shimmer identically.
 * @param {Object} props
 * @param {string} [props.name] Width of the name bar.
 * @param {string[]} [props.lines] Width of each body line.
 */
export const CommentSkeleton = ({ name = '28%', lines = ['60%'] }) => (
  <div className={styles['comment-skeleton']}>
    <div className={clsx(styles['comment-skeleton__avatar'], 'shimmer')} />
    <div className={styles['comment-skeleton__body']}>
      <div className={styles['comment-skeleton__header']}>
        <div className={clsx(styles['comment-skeleton__name'], 'shimmer')} style={{ width: name }} />
        <div className={clsx(styles['comment-skeleton__chip'], 'shimmer')} />
        <div className={clsx(styles['comment-skeleton__options'], 'shimmer')} />
      </div>
      {lines.map((width, i) => (
        <div key={i} className={clsx(styles['comment-skeleton__line'], 'shimmer')} style={{ width }} />
      ))}
    </div>
  </div>
)

// Name and line widths cycle per row so a stack of them doesn't read as a mechanical grid.
const ROWS = [
  { name: '18%', lines: ['45%'] },
  { name: '23%', lines: ['100%', '65%'] },
  { name: '16%', lines: ['35%'] },
  { name: '27%', lines: ['100%', '100%', '75%'] },
  { name: '20%', lines: ['55%'] },
]

export default function CommentSkeletonList({ count = 5 }) {
  return (
    <div className={styles['comment-skeleton-list']} aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <CommentSkeleton key={i} {...ROWS[i % ROWS.length]} />
      ))}
    </div>
  )
}
