import clsx from 'clsx'
import { ArrowDownIcon, ArrowUpIcon } from '@phosphor-icons/react'
import { formatDay, formatNumber } from './ranking'
import styles from './RankChange.module.scss'

/**
 * How a rank moved in the last week: an arrow and the places, "New" for a wallet that was not
 * ranked then. A rank that held says nothing, and neither does one with no week-old rank to compare.
 * @param {Object} props
 * @param {number} props.place
 * @param {number|null} [props.previous] The rank a week ago; null when it had none.
 * @param {string} [props.comparedTo] When that was.
 * @param {boolean} [props.worded=false] Adds "this week", where it stands alone.
 */
export default function RankChange({ place, previous, comparedTo, worded = false }) {
  if (previous === undefined || previous === place) return null
  if (previous === null) {
    return (
      <span className={clsx(styles.change, styles['change--new'])} title="Not ranked a week ago">
        New
      </span>
    )
  }

  const isUp = previous > place
  const places = Math.abs(previous - place)
  const Arrow = isUp ? ArrowUpIcon : ArrowDownIcon
  const words = `${isUp ? 'Up' : 'Down'} ${formatNumber(places)} ${places === 1 ? 'place' : 'places'} since ${comparedTo ? formatDay(comparedTo) : 'last week'}`

  return (
    <span className={clsx(styles.change, isUp ? styles['change--up'] : styles['change--down'])} title={words}>
      <Arrow size={11} weight="bold" aria-hidden="true" />
      <span aria-hidden="true">
        {formatNumber(places)}
        {worded && ' this week'}
      </span>
      <span className={styles.change__words}>{words}</span>
    </span>
  )
}
