'use client'

/**
 * @file components/music/PlayButton.jsx
 * @description The round button that plays and pauses a song.
 */

import clsx from 'clsx'
import PlaySign from './PlaySign'
import styles from './PlayButton.module.scss'

const ICON_PIXELS = { small: 16, medium: 20, large: 24 }

/**
 * @param {Object} props
 * @param {'idle' | 'loading' | 'playing' | 'paused' | 'failed'} props.state What the song is doing (useSongState).
 * @param {string} props.title What it plays, for people who do not see it.
 * @param {() => void} props.onPress
 * @param {'small' | 'medium' | 'large'} [props.size]
 * @param {string} [props.className]
 */
export default function PlayButton({ state, title, onPress, size = 'medium', className }) {
  const isOn = state === 'playing' || state === 'loading'
  return (
    <button type="button" className={clsx(styles.play, styles[`play--${size}`], className)} onClick={onPress} aria-label={`${isOn ? 'Pause' : 'Play'} ${title}`}>
      <PlaySign state={state} size={ICON_PIXELS[size]} />
    </button>
  )
}
