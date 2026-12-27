/**
 * @file components/music/SoundBars.jsx
 * @description Three small bars that dance while a song plays.
 */

import clsx from 'clsx'
import styles from './SoundBars.module.scss'

export default function SoundBars({ playing, className }) {
  return (
    <span className={clsx(styles.bars, playing && styles['bars--playing'], className)} aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  )
}
