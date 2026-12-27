'use client'

/**
 * @file components/music/PlayControls.jsx
 * @description The buttons of the music player: shuffle, back, play, next and repeat.
 */

import clsx from 'clsx'
import { RepeatIcon, RepeatOnceIcon, ShuffleIcon, SkipBackIcon, SkipForwardIcon } from '@phosphor-icons/react'
import { changeRepeat, goBack, goNext, pause, resume, toggleShuffle } from '@/lib/music/player'
import { useCurrentSong, useMusicStore } from '@/stores/useMusicStore'
import PlayButton from './PlayButton'
import styles from './PlayControls.module.scss'

const REPEATS = { off: 'Repeat is off', all: 'All songs repeat', one: 'This song repeats' }

/**
 * @param {Object} props
 * @param {boolean} [props.large]
 * @param {string} [props.className]
 */
export default function PlayControls({ large = false, className }) {
  const song = useCurrentSong()
  const { state, shuffle, repeat } = useMusicStore()
  const hasNext = useMusicStore(({ queue }) => queue.at < queue.order.length - 1 || (repeat === 'all' && queue.order.length > 1))
  const isOn = state === 'playing' || state === 'loading'
  const Repeat = repeat === 'one' ? RepeatOnceIcon : RepeatIcon
  const small = large ? 22 : 18

  return (
    <div className={clsx(styles.controls, large && styles['controls--large'], className)} role="group" aria-label="Player buttons">
      <button type="button" className={clsx(styles.controls__button, styles['controls__button--extra'], shuffle && styles['controls__button--on'])} onClick={toggleShuffle} aria-pressed={shuffle} aria-label="Shuffle" title="Shuffle">
        <ShuffleIcon size={small} weight="bold" aria-hidden="true" />
      </button>
      <button type="button" className={clsx(styles.controls__button, styles['controls__button--back'])} onClick={goBack} aria-label="Back" title="Back">
        <SkipBackIcon size={large ? 26 : 20} weight="fill" aria-hidden="true" />
      </button>
      <PlayButton state={state} title={song?.title ?? ''} onPress={isOn ? pause : resume} size={large ? 'large' : 'medium'} />
      <button type="button" className={styles.controls__button} onClick={goNext} disabled={!hasNext} aria-label="Next song" title="Next song">
        <SkipForwardIcon size={large ? 26 : 20} weight="fill" aria-hidden="true" />
      </button>
      <button type="button" className={clsx(styles.controls__button, styles['controls__button--extra'], repeat !== 'off' && styles['controls__button--on'])} onClick={changeRepeat} aria-label={REPEATS[repeat]} title={REPEATS[repeat]}>
        <Repeat size={small} weight="bold" aria-hidden="true" />
      </button>
    </div>
  )
}
