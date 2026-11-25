import clsx from 'clsx'
import Shimmer from '@/components/ui/Shimmer'
import styles from './ActivitySkeleton.module.scss'

// Fixed widths rather than random ones: the server and client render the same skeleton, and the
// varied lengths read as sentences instead of a striped block
const ROWS = ['78%', '62%', '86%', '54%', '70%', '82%', '58%', '74%']

/**
 * The feed's shape while the first page loads: a day label over a card of rows, each with the
 * kind icon, the sentence, the time line and the Details pill in the same grid as ActivityRow,
 * so the real rows land without the page jumping.
 * `withBar` draws the toolbar too, for the route's loading.jsx where the stream is not mounted yet.
 */
export default function ActivitySkeleton({ withBar = false }) {
  return (
    <div className={styles.skeleton} role="progressbar" aria-label="Loading activity">
      {withBar && (
        <div className={styles.skeleton__bar} aria-hidden="true">
          <Shimmer className={clsx(styles.skeleton__pill, styles['skeleton__pill--filters'])} />
          <Shimmer className={clsx(styles.skeleton__pill, styles['skeleton__pill--tools'])} />
        </div>
      )}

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
    </div>
  )
}
