import ProgressBar from '@/components/ui/ProgressBar'
import styles from './AchievementCatalog.module.scss'

// Most members have one to three, which fill one row of the shelf at every width
const TILES = 3
const ROWS = 6

/**
 * The reader's own page before their achievements arrive: the count, one row of badges and the list,
 * on the real layout, so nothing moves when they do.
 */
export default function CatalogPlaceholder() {
  return (
    <div className={styles.placeholder} aria-hidden="true">
      <div className={styles.catalog__progress}>
        <p>
          <strong><Line width="8rem" /></strong>
        </p>
        <ProgressBar percent={0} decorative />
      </div>

      <section>
        <h2 className={styles.catalog__heading}>Earned</h2>
        <ul className={styles.shelf}>
          {Array.from({ length: TILES }, (_, index) => (
            <li key={index}>
              <div className={styles.shelf__item}>
                <span className={styles.placeholder__badge} data-size="lg" />
                <span className={styles.shelf__name}><Line width="4.5rem" /></span>
                <span className={styles.shelf__when}><Line width="3.5rem" /></span>
              </div>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className={styles.catalog__heading}>Still to earn</h2>
        <ul className={styles.list}>
          {Array.from({ length: ROWS }, (_, index) => (
            <li key={index}>
              <div className={styles.list__item}>
                <span className={styles.placeholder__badge} />
                <span className={styles.list__what}>
                  <span><Line width="8rem" /></span>
                  <span className={styles.list__text}><Line width="14rem" /></span>
                </span>
                <span className={styles.list__facts}><Line width="5rem" /></span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

/** A shimmering word, no taller than the line of text it stands in for. */
const Line = ({ width }) => <span className={styles.placeholder__line} style={{ width }} />
