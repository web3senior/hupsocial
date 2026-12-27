import Shimmer from '@/components/ui/Shimmer'
import styles from './InsightsSkeleton.module.scss'

const TILES = Array.from({ length: 6 }, (_, index) => index)
const ROWS = ['82%', '64%', '74%', '58%', '70%']

/** The page's shape while it loads: six tiles, the chart, then a list, each where it will land. */
export default function InsightsSkeleton() {
  return (
    <div className={styles.skeleton} role="progressbar" aria-label="Loading insights">
      <div className={styles.skeleton__tiles} aria-hidden="true">
        {TILES.map((tile) => (
          <div key={tile} className={styles.skeleton__tile}>
            <Shimmer className={styles.skeleton__badge} />
            <Shimmer className={styles.skeleton__label} />
            <Shimmer className={styles.skeleton__value} />
          </div>
        ))}
      </div>

      <div className={styles.skeleton__panel} aria-hidden="true">
        <Shimmer className={styles.skeleton__title} />
        <Shimmer className={styles.skeleton__chart} />
      </div>

      <div className={styles.skeleton__panel} aria-hidden="true">
        <Shimmer className={styles.skeleton__title} />
        {ROWS.map((width) => (
          <div key={width} className={styles.skeleton__row}>
            <Shimmer className={styles.skeleton__picture} />
            <Shimmer className={styles.skeleton__text} style={{ width }} />
          </div>
        ))}
      </div>
    </div>
  )
}
