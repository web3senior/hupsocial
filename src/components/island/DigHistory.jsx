'use client'

/**
 * @file components/island/DigHistory.jsx
 * @description The Treasure dialog's History tab: where your digs stand today (dug toward the daily
 * cap, when free digs come back) and your last 50 digs, each with when, where, whether it was a free
 * or bought dig and what it found. So "where did my digs go?" has an answer on the island. At the
 * daily cap, free digs left over read as waiting, with when the UTC day turns on your own clock:
 * "today" is the UTC day, which for much of the world began the evening before.
 */

import clsx from 'clsx'
import { DAILY_DIG_CAP, DIG_PERIOD_HOURS, DIG_PERIOD_TIMES } from '@/config/islandDig'
import { ContentSpinner } from '@/components/Loading'
import { digHaul, digPaid, digPlace, digWhen } from './digLog'
import { Glyph } from './PearlIcon'
import { useDigHistory } from './useIslandDig'
import styles from './DigHistory.module.scss'

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' })
const localClock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

/**
 * @param {string|undefined} props.address the connected wallet
 * @param {object|null} props.me your counts, from useIslandDig
 * @param {string} props.nextIn how long until free digs come back ("5h 12m")
 * @param {number} props.now the HUD's clock (ms), so times move on without rendering impurely
 */
export default function DigHistory({ address, me, nextIn, now }) {
  const { entries, error, signedIn } = useDigHistory(address, true)
  const cap = me?.cap ?? DAILY_DIG_CAP
  const capped = Boolean(me && (me.dugToday ?? 0) >= cap)
  // When the UTC day (and with it the cap) turns, and when it began, on this browser's clock
  const day = 24 * 3600 * 1000
  const dayStart = now ? Math.floor(now / day) * day : null

  if (!signedIn) return <p className={styles.history__note}>Sign in to see your digs.</p>

  return (
    <section className={styles.history} aria-label="Your digs">
      {me && (
        <div className={styles.history__today}>
          <span>
            <strong>{me.dugToday ?? 0}</strong>/{cap} dug today
          </span>
          {capped ? (
            <span>
              <strong>{me.free}</strong> free waiting · today&rsquo;s limit is reached
            </span>
          ) : (
            <span>
              <strong>{me.free}</strong>/{me.daily} free left · more in {nextIn}
            </span>
          )}
        </div>
      )}
      {capped && dayStart && (
        <p className={clsx(styles.history__note, styles['history__note--capped'])}>
          You&rsquo;ve dug {cap} times since 00:00 UTC ({localClock.format(dayStart)} your time), the most in one UTC day. Your free and bought digs open again at 00:00 UTC, {localClock.format(dayStart + day)} your time.
        </p>
      )}
      <p className={styles.history__note}>
        Free digs come back every {DIG_PERIOD_HOURS} hours, at {DIG_PERIOD_TIMES}. The {cap} a day limit counts free and bought digs together over the UTC day, which resets at midnight UTC.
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
                  <Glyph emoji={haul[0]?.emoji ?? '⛏️'} size={24} />
                </span>
                <span className={styles.history__info}>
                  <strong>{haul.map((part) => part.text).join(' + ') || 'Nothing'}</strong>
                  <span>
                    {digPlace(entry)}
                    {paid && ` · ${paid}`}
                  </span>
                </span>
                <time className={styles.history__time} dateTime={new Date(entry.at).toISOString()} title={fullDate.format(entry.at)}>
                  {now ? digWhen(entry.at, now) : shortDate.format(entry.at)}
                </time>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
