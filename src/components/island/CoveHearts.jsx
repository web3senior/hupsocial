'use client'

/**
 * @file components/island/CoveHearts.jsx
 * @description Your hearts at Skull Cove (coveDanger): shown at the top of the screen while you're
 * near the pirates' island, or still healing after a hit. Each heart lost shakes the row and
 * flashes the screen's edge red. In the game HUD's glass.
 */

import clsx from 'clsx'
import { HeartIcon, SkullIcon } from '@phosphor-icons/react'
import { HudCard } from '@/components/game-hud/GameHud'
import { HEARTS, useCoveDanger } from './coveDanger'
import styles from './CoveHearts.module.scss'

export default function CoveHearts() {
  const { hearts, near, hits, fresh } = useCoveDanger()
  if (!near && hearts >= HEARTS) return null
  return (
    <>
      {/* Keyed by the hit count, so each hit replays the flash and the shake */}
      {fresh && <span key={`flash${hits}`} className={styles.flash} aria-hidden="true" />}
      <HudCard key={`row${hits}`} className={clsx(styles.hearts, fresh && styles['hearts--hit'])}>
        <SkullIcon size={16} weight="fill" aria-hidden="true" className={styles.hearts__skull} />
        <span className={styles.hearts__row} role="meter" aria-label="Hearts" aria-valuemin={0} aria-valuemax={HEARTS} aria-valuenow={hearts}>
          {Array.from({ length: HEARTS }, (_, i) => (
            <HeartIcon key={i} size={18} weight="fill" className={clsx(styles.hearts__heart, i >= hearts && styles['hearts__heart--lost'])} aria-hidden="true" />
          ))}
        </span>
      </HudCard>
    </>
  )
}
