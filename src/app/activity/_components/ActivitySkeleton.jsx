import clsx from 'clsx'
import styles from './ActivitySkeleton.module.scss'

// Rows per placeholder block, cycled, so the chain mixes busy blocks with single actions the way
// a real feed does
const ROWS_PER_BLOCK = [3, 1, 2, 1, 2, 3, 1]
const SENTENCE_WIDTHS = ['58%', '44%', '66%', '38%', '52%']
const BLOCK_COUNT = 9

/**
 * Placeholder for the first page of activity, drawn as the Blocks view draws it: the rail and its
 * node, a block header, and a card of action rows. It replaced a centred spinner that left the page
 * empty and then dropped a whole chain in at once.
 */
export default function ActivitySkeleton({ count = BLOCK_COUNT }) {
  let line = 0

  return (
    <div className={styles.skeleton} aria-hidden="true">
      {Array.from({ length: count }).map((_, block) => (
        <div key={block} className={styles.skeleton__block}>
          <div className={styles.skeleton__rail}>
            <span className={styles.skeleton__node} />
          </div>

          <div className={styles.skeleton__body}>
            <div className={styles.skeleton__head}>
              <span className={clsx(styles.skeleton__bar, styles['skeleton__bar--height'])} />
              <span className={clsx(styles.skeleton__bar, styles['skeleton__bar--chain'])} />
              <span className={clsx(styles.skeleton__bar, styles['skeleton__bar--time'])} />
            </div>

            <div className={styles.skeleton__card}>
              {Array.from({ length: ROWS_PER_BLOCK[block % ROWS_PER_BLOCK.length] }).map((__, row) => {
                const width = SENTENCE_WIDTHS[line++ % SENTENCE_WIDTHS.length]
                return (
                  <div key={row} className={styles.skeleton__row}>
                    <span className={styles.skeleton__icon} />
                    <span className={clsx(styles.skeleton__bar, styles['skeleton__bar--sentence'])} style={{ width }} />
                    <span className={clsx(styles.skeleton__bar, styles['skeleton__bar--hash'])} />
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
