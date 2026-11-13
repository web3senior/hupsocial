'use client'

import clsx from 'clsx'
import useAchievementCatalog from '@/hooks/useAchievementCatalog'
import { achievementBonusLabel } from '@/config/points'
import AchievementEmblem from '@/components/achievements/AchievementEmblem'
import Tooltip from '@/components/ui/Tooltip'
import styles from './AchievementMarks.module.scss'

const numberFormatter = new Intl.NumberFormat('en-US')

// The leaderboard row's emblem size; every surface draws the marks at this one scale
const MARK_SIZE = 30

/**
 * Achievement Marks
 * The one way a wallet's achievements are drawn as a set — the leaderboard's standings rows and the
 * profile both render this. Small glowing emblems, tucked under each other at rest and fanned out on
 * hover; each mark's tooltip card says what it is and what it is worth.
 *
 * @param {Object} props
 * @param {Array<string|{id: string, scope?: string}>} props.held Achievement ids, or earned rows
 *   (the same id can be held once per season scope).
 * @param {Array<{id: string, points: number}>} [props.bonuses] Airdrop bonuses paid this season.
 *   Given (the leaderboard), a mark that paid one wears the accent and every tooltip states its
 *   worth; left out (the profile), the tooltip names the season instead.
 * @param {(entry: {id: string, scope?: string}) => void} [props.onSelect] Makes each mark a button,
 *   e.g. to open the achievement's dialog. Without it the marks are tooltip-only.
 * @param {string} [props.className]
 */
export default function AchievementMarks({ held = [], bonuses, onSelect, className }) {
  const { achievementById } = useAchievementCatalog()
  const marks = held
    .map((entry) => (typeof entry === 'string' ? { id: entry } : entry))
    .map((entry) => ({ entry, item: achievementById(entry?.id) }))
    .filter(({ item }) => item)
  if (!marks.length) return null

  const paid = new Map((bonuses ?? []).map((bonus) => [bonus.id, bonus.points]))

  return (
    <ul className={clsx(styles.marks, className)} style={{ '--mark-size': `${MARK_SIZE}px` }} aria-label="Achievements">
      {marks.map(({ entry, item }) => {
        const points = paid.get(item.id)
        const season = entry.scope ? `Season ${entry.scope}` : ''
        const worth = bonuses
          ? points ? `+${numberFormatter.format(points)} points this season` : achievementBonusLabel(item.id) || 'No airdrop points'
          : season
        const label = worth ? `${item.name}: ${worth}` : item.name
        const tip = (
          <>
            <span className={styles.marks__tipName} style={item.color ? { color: item.color } : undefined}>{item.name}</span>
            {item.description && <span className={styles.marks__tipText}>{item.description}</span>}
            {worth && <span className={clsx(styles.marks__tipWorth, points && styles['marks__tipWorth--paid'])}>{worth}</span>}
          </>
        )
        const emblem = <AchievementEmblem item={item} size={MARK_SIZE} variant="glow" />

        return (
          <li key={`${item.id}:${entry.scope ?? ''}`} className={clsx(styles.marks__mark, points && styles['marks__mark--bonus'])}>
            <Tooltip content={tip} delay={150} className={clsx(styles.marks__tip, styles[`marks__tip--${item.rarity}`])}>
              {onSelect ? (
                <button type="button" className={clsx(styles.marks__hit, styles['marks__hit--button'])} aria-label={label} onClick={() => onSelect(entry)}>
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
    </ul>
  )
}
