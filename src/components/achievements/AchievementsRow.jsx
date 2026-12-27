'use client'

import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import Link from 'next/link'
import { COMMUNITY_STANDING, rarestFirst } from '@/config/achievements'
import useAchievementCatalog from '@/hooks/useAchievementCatalog'
import useFeatureAchievement from '@/hooks/useFeatureAchievement'
import AchievementMarks from './AchievementMarks'
import AchievementDialog from './AchievementDialog'
import styles from './AchievementsRow.module.scss'

export default function AchievementsRow({ achievements, address: wallet, owner = false, onSaved }) {
  const { achievementById, data: stats } = useAchievementCatalog()
  const dialogRef = useRef(null)
  const [selected, setSelected] = useState(null)
  const featuring = useFeatureAchievement(owner ? wallet : null, (featured) => onSaved?.({ ...achievements, featured }))
  const earned = rarestFirst(
    (achievements?.earned ?? []).filter((row) => achievementById(row.id)).sort((a, b) => b.awardedAt - a.awardedAt),
    (row) => achievementById(row.id),
  )

  const open = (row) => {
    // Drawn before it opens, so the focus goes to its close button rather than to an empty box
    flushSync(() => {
      setSelected(row)
      featuring.reset()
    })
    dialogRef.current?.open()
  }

  if (!earned.length) {
    if (!owner) return null
    // Standing is the community's call, so its owner is told plainly rather than left guessing.
    return achievements?.hidden
      ? <p className={styles.achievementsRow__empty}>Your achievements are hidden while {COMMUNITY_STANDING.blockedByOg} or more OG members have you blocked. They come back when enough of them unblock you.</p>
      : <p className={styles.achievementsRow__empty}>No achievements yet · <Link href="/achievements">See all achievements →</Link></p>
  }
  return (
    <section className={styles.achievementsRow} aria-label="Earned achievements">
      <header className={styles.achievementsRow__heading}>
        <h3>Achievements</h3>
        <Link href="/achievements">See all →</Link>
      </header>
      {/* The leaderboard's marks, so achievements read the same on every surface; a tap opens the
          dialog, where the owner can put one beside their name */}
      <AchievementMarks held={earned} onSelect={open} />
      <AchievementDialog
        ref={dialogRef}
        item={selected && achievementById(selected.id)}
        award={selected}
        stats={stats}
        featured={achievements.featured}
        featuring={featuring}
      />
    </section>
  )
}
