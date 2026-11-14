'use client'

import ActivityRow from './ActivityRow'
import styles from './ActivityFeed.module.scss'

/**
 * The default reading of the stream: who did what, grouped by day. No block heights and no hashes
 * on the surface — each row keeps a Details button for the onchain receipt, so nothing is hidden,
 * it just is not the first thing a newcomer has to decode.
 */
export default function ActivityFeed({ days }) {
  return (
    <div className={styles.feed}>
      {days.map((day) => (
        <section key={day.key} className={styles.feed__day} aria-label={day.label}>
          <h2 className={styles.feed__label}>{day.label}</h2>

          <div className={styles.feed__card}>
            {day.rows.map((row) => (
              <ActivityRow key={row.uid} row={row} showTime />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
