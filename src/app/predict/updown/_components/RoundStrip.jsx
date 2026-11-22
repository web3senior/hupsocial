import clsx from 'clsx'
import { CaretDownIcon, MinusIcon, TriangleIcon } from '@phosphor-icons/react'
import NativePopover from '@/components/ui/NativePopover'
import { roundStartText } from './roundTime'
import styles from './UpDownBoard.module.scss'

const dayOf = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const WORD = { up: 'Up won', down: 'Down won', void: 'Refunded' }

/** The mark inside a result dot. An icon, not a ▲ glyph: text triangles ride the font's baseline
 *  and sit off-centre, an SVG centres exactly. */
const ResultMark = ({ result }) =>
  result === 'void' ? (
    <MinusIcon size={10} weight="bold" />
  ) : (
    <TriangleIcon size={9} weight="fill" className={clsx(result === 'down' && styles['updown__mark--down'])} />
  )

/**
 * Round navigation, like an exchange's time strip: a "Past" menu of settled rounds (the last three
 * results on its face), then the live round and the next one. Picking a past round opens its
 * outcome; the live and next chips return to trading.
 * @param {{
 *   results: Array<{ epoch: number, startsAt: number, result: 'up'|'down'|'void' }>,
 *   viewEpoch: number|null,
 *   liveStart: number,
 *   nextStart: number,
 *   onView: (epoch: number|null) => void,
 * }} props results newest first; times in unix seconds
 */
export default function RoundStrip({ results, viewEpoch, liveStart, nextStart, onView }) {
  // The live round is "now", so its day is today; reading the clock here would make render impure
  const today = dayOf.format(liveStart * 1000)
  const viewingPast = viewEpoch !== null

  return (
    <nav className={styles.updown__strip} aria-label="Rounds">
      <NativePopover
        placement="bottom-start"
        className={styles.updown__pastPanel}
        trigger={
          <button type="button" className={clsx(styles.updown__pastTrigger, viewingPast && styles['updown__pastTrigger--active'])} disabled={!results.length}>
            Past
            <CaretDownIcon size={12} weight="bold" aria-hidden="true" />
            {results.slice(0, 3).map((round) => (
              <span key={round.epoch} className={clsx(styles.updown__dot, styles[`updown__dot--${round.result}`])} aria-hidden="true">
                <ResultMark result={round.result} />
              </span>
            ))}
          </button>
        }
      >
        {({ close }) => (
          <ul className={styles.updown__pastList}>
            {results.map((round) => {
              const day = dayOf.format(round.startsAt * 1000)
              return (
                <li key={round.epoch}>
                  <button
                    type="button"
                    className={clsx(styles.updown__pastItem, viewEpoch === round.epoch && styles['updown__pastItem--active'])}
                    onClick={() => {
                      onView(round.epoch)
                      close()
                    }}
                  >
                    <span className={clsx(styles.updown__dot, styles[`updown__dot--${round.result}`])} title={WORD[round.result]}>
                      <ResultMark result={round.result} />
                    </span>
                    <span>{roundStartText(round.startsAt, nextStart - liveStart)}</span>
                    <span className={styles.updown__muted}>· {day === today ? 'Today' : day}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </NativePopover>

      <button type="button" className={clsx(styles.updown__roundChip, styles['updown__roundChip--live'], !viewingPast && styles['updown__roundChip--active'])} onClick={() => onView(null)}>
        <span className={styles.updown__liveTag}>Live</span>
        {roundStartText(liveStart, nextStart - liveStart)}
      </button>
      <button type="button" className={styles.updown__roundChip} onClick={() => onView(null)} title="Bets are open for this round">
        {roundStartText(nextStart, nextStart - liveStart)}
      </button>
    </nav>
  )
}
