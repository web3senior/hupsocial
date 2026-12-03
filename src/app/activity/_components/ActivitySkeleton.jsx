import clsx from 'clsx'
import Shimmer from '@/components/ui/Shimmer'
import styles from './ActivitySkeleton.module.scss'

// Fixed widths rather than random ones: the server and client render the same skeleton, and the
// varied lengths read as sentences instead of a striped block
const WIDTHS = ['78%', '62%', '86%', '54%', '70%', '82%', '58%', '74%']

// Enough rows to run past the bottom of a tall screen (a row is about 3.5rem), so the skeleton
// fills the page instead of stopping a third of the way down. The card clips the overflow.
const ROWS = Array.from({ length: 28 }, (_, index) => WIDTHS[index % WIDTHS.length])

/**
 * The feed's shape while the first page loads: a day label over a card of rows, each with the
 * kind icon, the sentence, the time line and the Details pill in the same grid as ActivityRow,
 * so the real rows land without the page jumping.
 * `withBar` draws the title row and the card too, for the route's loading.jsx where the stream is
 * not mounted yet.
 */
export default function ActivitySkeleton({ withBar = false }) {
  const day = (
    <div className={styles.skeleton__day} aria-hidden="true">
      <Shimmer className={styles.skeleton__label} />

      <div className={styles.skeleton__card}>
        {ROWS.map((width, index) => (
          <div key={index} className={styles.skeleton__row}>
            <Shimmer className={styles.skeleton__icon} />
            <div className={styles.skeleton__body}>
              <Shimmer className={styles.skeleton__sentence} style={{ width }} />
              <Shimmer className={styles.skeleton__when} />
            </div>
            <Shimmer className={styles.skeleton__details} />
          </div>
        ))}
      </div>
    </div>
  )

  if (!withBar) {
    return (
      <div className={styles.skeleton} role="progressbar" aria-label="Loading activity">
        {day}
      </div>
    )
  }

  return (
    <div className={clsx(styles.skeleton, styles['skeleton--framed'])} role="progressbar" aria-label="Loading activity">
      <div className={styles.skeleton__bar} aria-hidden="true">
        <span className={styles.skeleton__title}>
          Activity
          <Shimmer className={styles.skeleton__filter} />
        </span>
        <Shimmer className={styles.skeleton__more} />
      </div>

      <div className={styles.skeleton__frame}>{day}</div>
    </div>
  )
}
