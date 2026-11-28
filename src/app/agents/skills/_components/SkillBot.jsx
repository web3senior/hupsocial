'use client'

import { useMemo } from 'react'
import { SKILL_CATEGORIES } from '@/config/skills'
import { skillAvatarDataUri } from '@/lib/skillAvatar'

/**
 * A skill's brain-dome bot, tinted by its category; `activity` (0–1) brightens the brain glow.
 * @param {{category: string, activity?: number, size?: number, className?: string, background?: boolean}} props
 */
export default function SkillBot({ category, activity = 0.4, size = 96, className, background = true }) {
  const hue = SKILL_CATEGORIES[category]?.hue ?? SKILL_CATEGORIES.verdict.hue
  // Bucketed so a live count ticking up does not rebuild the image on every refresh
  const level = Math.round(Math.max(0, Math.min(1, activity)) * 4) / 4
  const src = useMemo(() => skillAvatarDataUri({ hue, activity: level, background }), [hue, level, background])

  return <img src={src} alt="" width={size} height={Math.round(size * 1.04)} className={className} draggable={false} />
}
