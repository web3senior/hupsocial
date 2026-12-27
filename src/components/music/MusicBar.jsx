'use client'

/**
 * @file components/music/MusicBar.jsx
 * @description The music player while somebody does something else: a bar that stays at the bottom of
 * every page. On phones it stands over the tab bar with the buttons used most.
 */

import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { CaretUpIcon, QueueIcon, QuotesIcon, XIcon } from '@phosphor-icons/react'
import { closePlayer, openPlayer, seek, showInPlayer } from '@/lib/music/player'
import { formatVoiceDuration as clock } from '@/lib/voiceMessage'
import { useMusicStore } from '@/stores/useMusicStore'
import LineSlider from './LineSlider'
import { lightClass, lightStyle } from './light'
import PlayControls from './PlayControls'
import SongCover from './SongCover'
import SongHeart from './SongHeart'
import VolumeLine from './VolumeLine'
import styles from './MusicBar.module.scss'

/** Where the song is. On its own, because it changes four times a second. */
function BarTime({ song }) {
  const time = useMusicStore((now) => now.time)
  const seconds = Math.round(song.seconds)
  return (
    <div className={styles.time} style={{ '--share': Math.min(1, time / song.seconds) }}>
      <span className={styles.time__clock}>{clock(time)}</span>
      <LineSlider
        className={styles.time__line}
        label="Position in the song"
        value={Math.min(seconds, Math.round(time))}
        max={seconds}
        valueText={`${clock(time)} of ${clock(song.seconds)}`}
        onChange={(value) => seek(value / seconds)}
      />
      <span className={styles.time__clock}>{clock(song.seconds)}</span>
      <span className={styles.time__thin} aria-hidden="true" />
    </div>
  )
}

/** Opens the big player with the words, or what plays next, beside the record. */
const openAt = (view) => {
  showInPlayer(view)
  openPlayer()
}

/**
 * @param {Object} props
 * @param {Object} props.song
 * @param {boolean} props.shown False while it leaves.
 */
export default function MusicBar({ song, shown }) {
  const state = useMusicStore((now) => now.state)
  const { title, artist } = song

  return (
    <Rise as="section" show={shown} className={clsx(styles.bar, lightClass)} style={lightStyle(song.id)} aria-label="Music player" data-music-bar="">
      <div className={styles.bar__song}>
        <button type="button" className={styles.bar__open} onClick={openPlayer} aria-haspopup="dialog" aria-label={`${title} by ${artist.name}. Open the player`}>
          <span className={styles.bar__picture}>
            <span className={clsx(styles.bar__disc, state === 'playing' && styles['bar__disc--turning'])}>
              <SongCover song={song} eager className={styles.bar__cover} />
            </span>
            <span className={styles.bar__up}>
              <CaretUpIcon size={20} weight="bold" aria-hidden="true" />
            </span>
          </span>
          <span className={styles.bar__words}>
            <span className={styles.bar__title}>{title}</span>
            <span className={styles.bar__artist}>{artist.name}</span>
          </span>
        </button>
        <SongHeart song={song} className={styles.bar__heart} />
      </div>

      <div className={styles.bar__middle}>
        <PlayControls className={styles.bar__buttons} />
        <BarTime song={song} />
      </div>

      <div className={styles.bar__end}>
        {song.hasWords && (
          <button type="button" className={clsx(styles.bar__button, styles['bar__button--view'])} onClick={() => openAt('words')} aria-haspopup="dialog" aria-label="Words" title="Words">
            <QuotesIcon size={18} weight="fill" aria-hidden="true" />
          </button>
        )}
        <button type="button" className={clsx(styles.bar__button, styles['bar__button--view'])} onClick={() => openAt('next')} aria-haspopup="dialog" aria-label="Up next" title="Up next">
          <QueueIcon size={20} aria-hidden="true" />
        </button>
        <VolumeLine className={styles.bar__volume} />
        <button type="button" className={styles.bar__button} onClick={closePlayer} aria-label="Stop and close the player" title="Stop and close">
          <XIcon size={16} weight="bold" aria-hidden="true" />
        </button>
      </div>

      {state === 'failed' && (
        <p className={styles.bar__failed} role="alert">
          {navigator.onLine ? 'This song could not be played.' : 'You are offline.'}
        </p>
      )}
    </Rise>
  )
}
