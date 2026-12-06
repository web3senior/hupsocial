'use client'

/**
 * @file components/island/DigHistory.jsx
 * @description The Treasure dialog's History tab: where your digs stand today (dug toward the daily
 * cap, when free digs come back) and your last 50 digs, each with when, where, whether it was a free
 * or bought dig and what it found. So "where did my digs go?" has an answer on the island.
 */

import clsx from 'clsx'
import { DAILY_DIG_CAP, DIG_PERIOD_HOURS } from '@/config/islandDig'
import { ContentSpinner } from '@/components/Loading'
import { digHaul, digPaid, digPlace } from './digLog'
import { useDigHistory } from './useIslandDig'
import styles from './DigHistory.module.scss'

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' })

/** "just now", "12 minutes ago", "5 hours ago", then the date and time. */
const when = (at, now) => {
  const minutes = Math.round((now - at) / 60000)
  if (minutes < 1) return relative.format(0, 'second')
  if (minutes < 60) return relative.format(-minutes, 'minute')
  if (minutes < 24 * 60) return relative.format(-Math.round(minutes / 60), 'hour')
  return shortDate.format(at)
}

/**
 * @param {string|undefined} props.address the connected wallet
 * @param {object|null} props.me your counts, from useIslandDig
 * @param {string} props.nextIn how long until free digs come back ("5h 12m")
 * @param {number} props.now the HUD's clock (ms), so times move on without rendering impurely
 */
export default function DigHistory({ address, me, nextIn, now }) {
  const { entries, error, signedIn } = useDigHistory(address, true)
  const cap = me?.cap ?? DAILY_DIG_CAP

  if (!signedIn) return <p className={styles.history__note}>Sign in to see your digs.</p>

  return (
    <section className={styles.history} aria-label="Your digs">
      {me && (
        <div className={styles.history__today}>
          <span>
            <strong>{me.dugToday ?? 0}</strong>/{cap} dug today
          </span>
          <span>
            <strong>{me.free}</strong>/{me.daily} free left · more in {nextIn}
          </span>
        </div>
      )}
      <p className={styles.history__note}>
        Free digs come back every {DIG_PERIOD_HOURS} hours, at 00:00 and 12:00 UTC. The {cap} a day limit counts free and bought digs together and resets at midnight UTC.
      </p>
      {error ? (
        <p className={styles.history__note}>{error.message}</p>
      ) : !entries ? (
        <ContentSpinner />
      ) : !entries.length ? (
        <p className={styles.history__note}>No digs yet. Find a gold X, stand on it and dig!</p>
      ) : (
        <ol className={styles.history__list}>
          {entries.map((entry) => {
            const haul = digHaul(entry)
            const paid = digPaid(entry)
            return (
              <li key={entry.id} className={clsx(styles.history__row, entry.kind !== 'public' && styles[`history__row--${entry.kind}`])}>
                <span className={styles.history__emoji} aria-hidden="true">
                  {haul[0]?.emoji ?? '⛏️'}
                </span>
                <span className={styles.history__info}>
                  <strong>{haul.map((part) => part.text).join(' + ') || 'Nothing'}</strong>
                  <span>
                    {digPlace(entry)}
                    {paid && ` · ${paid}`}
                  </span>
                </span>
                <time className={styles.history__time} dateTime={new Date(entry.at).toISOString()} title={fullDate.format(entry.at)}>
                  {now ? when(entry.at, now) : shortDate.format(entry.at)}
                </time>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
