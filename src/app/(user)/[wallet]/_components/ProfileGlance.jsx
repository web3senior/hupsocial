'use client'

import { CaretRightIcon } from '@phosphor-icons/react'
import AchievementEmblem from '@/components/achievements/AchievementEmblem'
import { RARITIES } from '@/config/achievements'
import useAchievementCatalog from '@/hooks/useAchievementCatalog'
import { activityTotal, useProfileActivity } from '@/hooks/useProfileActivity'
import styles from './ProfileGlance.module.scss'

const MARKS_SHOWN = 4
const MARK_SIZE = 26
const compactNumber = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const count = (number, one, many) => `${compactNumber.format(number)} ${number === 1 ? one : many}`

/**
 * Where there is no room for About beside the posts: its two numbers in one line, so achievements and
 * activity still show at a glance. A press opens the whole of it.
 * @param {Object} props
 * @param {string} props.address The profile's wallet.
 * @param {{ earned?: Array<{ id: string, scope?: string }> }} [props.achievements]
 * @param {() => void} props.onOpen
 */
export default function ProfileGlance({ address, achievements, onOpen }) {
  const { achievementById } = useAchievementCatalog()
  const { data, isPending } = useProfileActivity(address)
  // The rarest first, as About has them
  const earned = (achievements?.earned ?? [])
    .map((row) => ({ key: `${row.id}:${row.scope ?? ''}`, item: achievementById(row.id) }))
    .filter(({ item }) => item)
    .sort((a, b) => RARITIES.indexOf(b.item.rarity) - RARITIES.indexOf(a.item.rarity))
  const actions = data?.totals ? activityTotal(data.totals) : 0
  const facts = [
    earned.length > 0 && count(earned.length, 'achievement', 'achievements'),
    actions > 0 && count(actions, 'action', 'actions'),
  ].filter(Boolean)

  return (
    <button type="button" className={styles.glance} onClick={onOpen}>
      {earned.length > 0 && (
        <span className={styles.glance__marks} aria-hidden="true">
          {earned.slice(0, MARKS_SHOWN).map(({ key, item }) => (
            <AchievementEmblem key={key} item={item} size={MARK_SIZE} variant="glow" />
          ))}
        </span>
      )}
      {/* An empty line keeps its height until there is something to say */}
      <span className={styles.glance__facts}>{facts.length > 0 ? facts.join(' · ') : isPending ? ' ' : 'No onchain activity yet'}</span>
      <CaretRightIcon size={14} weight="bold" aria-hidden="true" className={styles.glance__caret} />
    </button>
  )
}
