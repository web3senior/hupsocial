'use client'

import clsx from 'clsx'
import useAchievementCatalog from '@/hooks/useAchievementCatalog'
import { RARITY_LABELS, rarestFirst } from '@/config/achievements'
import AchievementEmblem from '@/components/achievements/AchievementEmblem'
import Tooltip from '@/components/ui/Tooltip'
import styles from './AchievementMarks.module.scss'

const listFormatter = new Intl.ListFormat('en-US')

// Every surface draws the marks at this one scale
const MARK_SIZE = 30

/**
 * Achievement Marks
 * The one way a wallet's achievements are drawn as a set — the leaderboard's standings rows and the
 * profile both render this. Small badges, the rarest first and on top, tucked under each other at
 * rest and fanned out on hover; each mark's tooltip card says what it is and what it is for.
 *
 * The gap between overlapping marks is the colour behind them: a parent that is not the page
 * surface sets `--emblem-gap`.
 *
 * @param {Object} props
 * @param {Array<string|{id: string}>} props.held Achievement ids, or earned rows.
 * @param {number} [props.max] Marks to draw; the rest are counted in a "+N" that names them.
 * @param {(entry: {id: string}) => void} [props.onSelect] Makes each mark a button
 *   that opens the achievement's dialog. Without it the marks are tooltip-only.
 * @param {string} [props.className]
 */
export default function AchievementMarks({ held = [], max = Infinity, onSelect, className }) {
  const { achievementById } = useAchievementCatalog()
  const marks = rarestFirst(
    held
      .map((entry) => (typeof entry === 'string' ? { id: entry } : entry))
      .map((entry) => ({ entry, item: achievementById(entry?.id) }))
      .filter(({ item }) => item),
    ({ item }) => item,
  )
  if (!marks.length) return null

  // One mark alone never hides behind a "+1" of the same width
  const shown = marks.length > max + 1 ? marks.slice(0, max) : marks
  const rest = marks.slice(shown.length)
  const restNames = listFormatter.format(rest.map(({ item }) => item.name))

  return (
    <ul className={clsx(styles.marks, className)} style={{ '--mark-size': `${MARK_SIZE}px` }} aria-label="Achievements">
      {shown.map(({ entry, item }, index) => {
        const kind = RARITY_LABELS[item.rarity]
        const label = `${item.name}, ${kind}`
        const tip = (
          <>
            <span className={styles.marks__tipName}>{item.name}</span>
            <span className={styles.marks__tipKind}>{kind}</span>
            {item.description && <span className={styles.marks__tipText}>{item.description}</span>}
          </>
        )
        const emblem = <AchievementEmblem item={item} size={MARK_SIZE} ring />

        return (
          <li key={item.id} className={styles.marks__mark} style={{ '--mark-layer': shown.length - index }}>
            <Tooltip content={tip} delay={150} className={styles.marks__tip}>
              {onSelect ? (
                <button type="button" className={clsx(styles.marks__hit, styles['marks__hit--button'])} aria-label={label} aria-haspopup="dialog" onClick={() => onSelect(entry)}>
                  {emblem}
                </button>
              ) : (
                <span className={styles.marks__hit} tabIndex={0} role="img" aria-label={label}>
                  {emblem}
                </span>
              )}
            </Tooltip>
          </li>
        )
      })}

      {rest.length > 0 && (
        <li className={styles.marks__rest}>
          <Tooltip content={restNames} delay={150}>
            <span tabIndex={0} role="img" aria-label={`${rest.length} more: ${restNames}`}>
              +{rest.length}
            </span>
          </Tooltip>
        </li>
      )}
    </ul>
  )
}
