import { scoreParts } from '@/lib/scoreParts'
import { formatNumber } from './ranking'
import styles from './ScoreParts.module.scss'

/**
 * Where a ranked wallet's points come from, biggest first: what it did, how often, and what that
 * added. The parts add up to the total they are opened from.
 */
export default function ScoreParts({ row }) {
  return (
    <ul className={styles.parts}>
      {scoreParts(row).map(({ id, label, count, points }) => (
        <li key={id} className={styles.parts__part}>
          <span className={styles.parts__label}>
            {label} <span className={styles.parts__count}>{formatNumber(count)}</span>
          </span>
          <span className={styles.parts__points}>+{formatNumber(points)}</span>
        </li>
      ))}
    </ul>
  )
}
