'use client'

/**
 * @file components/music/RecordCard.jsx
 * @description A song inside a post, as a record player. The sound is the one music player's, so it
 * goes on in the bar when the post scrolls away.
 */

import Link from 'next/link'
import clsx from 'clsx'
import { Morph } from 'cube-motion/react'
import { SparkleIcon, WaveformIcon } from '@phosphor-icons/react'
import { artistPath, songPath } from '@/config/music'
import { openPlayer, pressSong } from '@/lib/music/player'
import { useSongState } from '@/stores/useMusicStore'
import { lightClass, lightStyle } from './light'
import PlayButton from './PlayButton'
import SongHeart from './SongHeart'
import SongMenu from './SongMenu'
import SongRecord from './SongRecord'
import styles from './RecordCard.module.scss'

/**
 * @param {Object} props
 * @param {Object} props.song As the server lists it.
 * @param {boolean} [props.priority] For a post at the top of a feed: its cover loads at once.
 */
export default function RecordCard({ song, priority = false }) {
  const state = useSongState(song.id)
  const isIn = state !== 'idle'

  return (
    <article className={clsx(styles.record, lightClass)} style={lightStyle(song.id)} onClick={(event) => event.stopPropagation()}>
      <header className={styles.record__top}>
        <p className={styles.record__state}>
          <WaveformIcon size={20} weight="bold" aria-hidden="true" />
          <Morph active={state === 'playing'} off={isIn ? 'Paused' : 'Press play'} on="Now spinning" />
        </p>
      </header>

      <SongRecord song={song} onCover={openPlayer} priority={priority} hint={<span className={clsx(styles.record__hint, isIn && styles['record__hint--shown'])}>Turn the record to skip</span>}>
        <div className={styles.record__about}>
          <h3 className={styles.record__title}>
            <Link href={songPath(song.id)}>{song.title}</Link>
          </h3>
          <p className={styles.record__artist}>
            <Link href={artistPath(song.artist.id)}>{song.artist.name}</Link>
            {song.ai && (
              <span className={styles.record__made}>
                <SparkleIcon size={13} weight="fill" aria-hidden="true" />
                Made with AI
              </span>
            )}
          </p>
        </div>
      </SongRecord>

      <div className={styles.record__controls}>
        <SongHeart song={song} counted className={styles.record__heart} />
        <PlayButton state={state} title={song.title} onPress={() => pressSong(song)} size="large" />
        <SongMenu song={song} className={styles.record__more} />
      </div>

      {state === 'failed' && (
        <p className={styles.record__error} role="alert">
          This song could not be played. Press play to try again.
        </p>
      )}
    </article>
  )
}
