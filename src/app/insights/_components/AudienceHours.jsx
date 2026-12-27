'use client'

import { useId, useMemo, useState } from 'react'
import clsx from 'clsx'
import { BAND_HOURS } from '@/lib/insights/insightsMath'
import { timeZoneLongName } from '@/lib/scheduledPosts'
import { formatHour, formatNumber, formatWeekday } from './format'
import Panel from './Panel'
import styles from './AudienceHours.module.scss'

const LEVELS = [0, 1, 2, 3, 4]
/* An hour is named over every third column: midnight, 6, noon, 6 */
const HEADING_SPAN = 3

const slotName = ({ weekday, hour }, width = 'long') => `${formatWeekday(weekday, width)}, ${formatHour(hour)} – ${formatHour(hour + BAND_HOURS)}`

/** The shade of each slot, by the quartiles of the busy ones, so a quiet account's best still stands out. */
function readLevels(average) {
  const busy = average
    .flat()
    .filter((value) => value > 0)
    .sort((a, b) => a - b)
  const quartile = (part) => busy[Math.min(busy.length - 1, Math.floor(part * busy.length))]
  const steps = [quartile(0.25), quartile(0.5), quartile(0.75)]
  return average.map((row) => row.map((value) => (value > 0 ? 1 + steps.filter((step) => value > step).length : 0)))
}

/**
 * When readers are around, as a week of two-hour slots, with the three best ones named. An
 * account too new to have a pattern of its own is shown when all of Hup is active, and told so.
 * @param {Object} props
 * @param {Object|null} props.hours The API's grid, or null when there is not enough of either.
 * @param {string} props.timeZone The zone the grid was worked out in.
 */
export default function AudienceHours({ hours, timeZone }) {
  const gridId = useId()
  const [spot, setSpot] = useState(null)
  const levels = useMemo(() => (hours ? readLevels(hours.average) : null), [hours])

  if (!hours) return null

  const isOwn = hours.source === 'own'
  const columns = hours.average[0].length
  const cellId = ({ weekday, band }) => `${gridId}-${weekday}-${band}`
  // Where the keyboard starts from: the best slot, which is what they came to find
  const first = hours.best[0] ? { weekday: hours.best[0].weekday, band: hours.best[0].hour / BAND_HOURS } : { weekday: 0, band: 0 }

  const describe = ({ weekday, band }) => {
    const slot = slotName({ weekday, hour: band * BAND_HOURS })
    if (!isOwn) return slot
    const visits = hours.visits[weekday][band]
    const turns = hours.turns[weekday][band]
    return `${slot}: ${visits === 1 ? '1 visit' : `${formatNumber(visits)} visits`}${turns > 1 ? ` over ${turns} weeks` : ''}`
  }

  const readSpot = (event) => {
    const cell = event.target.closest('[data-band]')
    if (cell) setSpot({ weekday: Number(cell.dataset.weekday), band: Number(cell.dataset.band) })
  }

  // One tab stop for the whole grid, then the arrow keys, instead of 84 of them
  const moveSpot = (event) => {
    const step = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key]
    if (!step) return
    event.preventDefault()
    setSpot((current) => {
      const { weekday, band } = current ?? first
      return { weekday: (weekday + step[0] + 7) % 7, band: (band + step[1] + columns) % columns }
    })
  }

  return (
    <Panel
      title="When to post"
      hint={`${isOwn ? 'Counts everyone who saw, liked, commented on or reposted your posts, or opened your profile.' : 'Counts everyone who liked a post anywhere on Hup in the last 30 days.'} Posting a little before a busy time gives them something new to find.`}
      intro={isOwn ? 'Your readers are around most at these times.' : 'You need a few more visits to see your own pattern, so these are the busiest times on all of Hup.'}
      className={styles.hours}
    >
      {hours.best.length > 0 && (
        <ol className={styles.hours__best}>
          {hours.best.map((slot) => (
            <li key={`${slot.weekday}-${slot.hour}`} className={styles.hours__slot}>
              {slotName(slot, 'short')}
            </li>
          ))}
        </ol>
      )}

      {/* Left to right in every language, as the chart's days are */}
      <table
        className={styles.hours__grid}
        dir="ltr"
        role="grid"
        aria-label="Visits by weekday and time"
        aria-activedescendant={spot ? cellId(spot) : undefined}
        tabIndex={0}
        onPointerOver={readSpot}
        onPointerDown={readSpot}
        // A finger leaves as soon as it lifts, which is when the slot it tapped is to be read
        onPointerLeave={(event) => event.pointerType === 'mouse' && setSpot(null)}
        onFocus={() => setSpot((current) => current ?? first)}
        onKeyDown={moveSpot}
        onBlur={() => setSpot(null)}
      >
        <thead>
          <tr>
            <td />
            {Array.from({ length: columns / HEADING_SPAN }, (_, index) => (
              <th key={index} scope="colgroup" colSpan={HEADING_SPAN} className={styles.hours__hour}>
                {formatHour(index * HEADING_SPAN * BAND_HOURS)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {levels.map((row, weekday) => (
            <tr key={weekday}>
              <th scope="row" className={styles.hours__day}>
                {formatWeekday(weekday, 'short')}
              </th>
              {row.map((level, band) => (
                <td
                  key={band}
                  id={cellId({ weekday, band })}
                  data-weekday={weekday}
                  data-band={band}
                  aria-label={describe({ weekday, band })}
                  className={clsx(
                    styles.hours__cell,
                    styles[`hours__cell--level${level}`],
                    spot?.weekday === weekday && spot.band === band && styles['hours__cell--spot'],
                  )}
                />
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <footer className={styles.hours__footer}>
        <p className={styles.hours__readout}>{spot ? describe(spot) : timeZoneLongName(timeZone)}</p>
        <span className={styles.hours__legend} aria-hidden="true">
          Quiet
          {LEVELS.map((level) => (
            <span key={level} className={clsx(styles.hours__cell, styles[`hours__cell--level${level}`])} />
          ))}
          Busy
        </span>
      </footer>
    </Panel>
  )
}
