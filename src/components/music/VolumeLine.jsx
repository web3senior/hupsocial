'use client'

/**
 * @file components/music/VolumeLine.jsx
 * @description How loud the music is. Phones have buttons for it, and most let no page change it, so
 * it is only there with a mouse.
 */

import clsx from 'clsx'
import { SpeakerHighIcon, SpeakerLowIcon, SpeakerSlashIcon } from '@phosphor-icons/react'
import { setVolume, toggleMuted } from '@/lib/music/player'
import { useMusicStore } from '@/stores/useMusicStore'
import LineSlider from './LineSlider'
import styles from './VolumeLine.module.scss'

const percent = new Intl.NumberFormat('en', { style: 'percent' })

export default function VolumeLine({ className }) {
  const volume = useMusicStore((now) => now.volume)
  const muted = useMusicStore((now) => now.muted)
  const level = muted ? 0 : volume
  const Icon = level === 0 ? SpeakerSlashIcon : level < 0.5 ? SpeakerLowIcon : SpeakerHighIcon

  return (
    <div className={clsx(styles.volume, className)}>
      <button type="button" className={styles.volume__button} onClick={toggleMuted} aria-pressed={level === 0} aria-label="Mute" title={level === 0 ? 'Turn sound on' : 'Mute'}>
        <Icon size={20} aria-hidden="true" />
      </button>
      <LineSlider className={styles.volume__line} label="Volume" value={Math.round(level * 100)} max={100} step={5} valueText={percent.format(level)} onChange={(value) => setVolume(value / 100)} />
    </div>
  )
}
