'use client'

import Panel from './Panel'
import styles from './RankedBars.module.scss'

/**
 * A few things compared by one number, best first. All bars share a hue: their order and length
 * say which is which, and the name beside each says what it is.
 * @param {Object} props
 * @param {string} props.title
 * @param {string} [props.hint] What the numbers count, behind the title's info dot.
 * @param {string} props.intro One line saying what is compared.
 * @param {string} props.color The bars' colour.
 * @param {Array<{key: string|number, label: string, note?: string, icon?: React.ReactNode, value: number, text: string}>} props.rows
 */
export default function RankedBars({ title, hint, intro, color, rows }) {
  const longest = Math.max(...rows.map((row) => row.value))

  return (
    <Panel title={title} hint={hint} intro={intro} style={{ '--bar': color }}>
      <ol className={styles.ranked__list}>
        {rows.map((row) => (
          <li key={row.key} className={styles.ranked__row}>
            <span className={styles.ranked__name}>
              {row.icon && (
                <span className={styles.ranked__icon} aria-hidden="true">
                  {row.icon}
                </span>
              )}
              <span className={styles.ranked__label}>{row.label}</span>
              {row.note && <span className={styles.ranked__note}>{row.note}</span>}
            </span>
            <span className={styles.ranked__value}>{row.text}</span>
            <span className={styles.ranked__track} aria-hidden="true">
              <span className={styles.ranked__bar} style={{ '--share': longest > 0 ? row.value / longest : 0 }} />
            </span>
          </li>
        ))}
      </ol>
    </Panel>
  )
}
