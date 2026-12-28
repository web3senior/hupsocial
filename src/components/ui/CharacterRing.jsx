import clsx from 'clsx'
import styles from './CharacterRing.module.scss'

// How close to the limit the ring starts counting down in figures
const COUNTDOWN_FROM = 99

const countFormat = new Intl.NumberFormat()

/**
 * How much of a text limit is used: a ring that fills, then counts down near the end and turns red
 * past it.
 * @param {{ length: number, max: number }} props
 */
export default function CharacterRing({ length, max }) {
  const left = max - length
  const isOver = left < 0
  const isNear = left <= COUNTDOWN_FROM

  return (
    <span className={clsx(styles.ring, isNear && styles['ring--near'], isOver && styles['ring--over'])}>
      <progress
        className={styles.ring__bar}
        value={Math.min(length, max)}
        max={max}
        aria-label="Characters used"
        aria-valuetext={`${countFormat.format(length)} of ${countFormat.format(max)}`}
        title={`${countFormat.format(length)} of ${countFormat.format(max)} characters`}
        style={{ '--value': Math.min(100, (length / max) * 100) }}
      />
      {isNear && (
        <span className={styles.ring__left} aria-hidden="true">
          {left < -999 ? '−1k' : left}
        </span>
      )}
      <span className={styles.ring__status} role="status">
        {isOver ? `Over the ${countFormat.format(max)} character limit` : ''}
      </span>
    </span>
  )
}
