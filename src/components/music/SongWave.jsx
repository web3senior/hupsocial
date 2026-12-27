'use client'

/**
 * @file components/music/SongWave.jsx
 * @description A song drawn as bars, as loud as it is at that point, and a slider over them to move
 * it. Coloured by `--ink`.
 */

import clsx from 'clsx'
import { formatVoiceDuration as clock } from '@/lib/voiceMessage'
import styles from './SongWave.module.scss'

const LOUDEST = 35

/** One bar for each character, 0 to z: a tenth of the height when silent, all of it when loudest. */
const barsOf = (wave) =>
  Array.from(wave, (letter, index) => {
    const half = 5 + (parseInt(letter, 36) / LOUDEST) * 40
    return `M${index * 10 + 5} ${50 - half}V${50 + half}`
  }).join('')

/**
 * The bars alone, those that were played in colour.
 * @param {Object} props
 * @param {string} props.wave How loud the song is from start to end, a character for each part.
 * @param {number} [props.progress] 0 to 1.
 * @param {string} [props.className]
 */
export function WaveBars({ wave, progress = 0, className }) {
  const bars = <path d={barsOf(wave)} />
  const box = { viewBox: `0 0 ${wave.length * 10} 100`, preserveAspectRatio: 'none' }
  return (
    <span className={clsx(styles.bars, className)} style={{ '--progress': `${progress * 100}%` }} aria-hidden="true">
      <svg {...box}>{bars}</svg>
      {progress > 0 && (
        <svg className={styles.bars__played} {...box}>
          {bars}
        </svg>
      )}
    </span>
  )
}

/**
 * @param {Object} props
 * @param {string} props.wave As WaveBars takes it.
 * @param {number} props.time Seconds played.
 * @param {number} props.progress The same as a share of the song, 0 to 1.
 * @param {number} props.duration Seconds.
 * @param {boolean} [props.disabled] While there is no song to move yet.
 * @param {(progress: number) => void} props.onSeek
 * @param {React.ReactNode} [props.children] Stands between the two times.
 */
export default function SongWave({ wave, time, progress, duration, disabled = false, onSeek, children }) {
  return (
    <div className={styles.wave}>
      <div className={styles.wave__line}>
        <WaveBars wave={wave} progress={progress} className={styles.wave__bars} />
        <input
          type="range"
          className={styles.wave__seek}
          min={0}
          max={Math.round(duration)}
          value={Math.round(progress * duration)}
          disabled={disabled}
          onChange={(event) => onSeek(Number(event.target.value) / Math.round(duration))}
          aria-label="Position in the song"
          aria-valuetext={`${clock(time)} of ${clock(duration)}`}
        />
      </div>
      <p className={styles.wave__times}>
        <span>{clock(time)}</span>
        {children}
        <span>{clock(duration)}</span>
      </p>
    </div>
  )
}
