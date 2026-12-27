'use client'

/**
 * @file components/music/SongRow.jsx
 * @description One song in a list. A press on it plays it, and the rest of the list after it. A right
 * click opens its menu.
 */

import { useRef } from 'react'
import clsx from 'clsx'
import IntentLink from '@/components/ui/IntentLink'
import { artistPath, songPath } from '@/config/music'
import { pressSong } from '@/lib/music/player'
import { formatVoiceDuration as clock } from '@/lib/voiceMessage'
import { useSongProgress } from '@/stores/useMusicStore'
import { lightClass, lightStyle } from './light'
import PlaySign from './PlaySign'
import SongCover from './SongCover'
import SongHeart from './SongHeart'
import SongMenu from './SongMenu'
import { WaveBars } from './SongWave'
import SoundBars from './SoundBars'
import styles from './SongRow.module.scss'

const countFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

/** Every second bar of the song: the row has half the room. */
const thinned = (wave) => Array.from(wave, (bar, place) => (place % 2 ? '' : bar)).join('')

/**
 * @param {Object} props
 * @param {Object} props.song
 * @param {Object[]} props.songs The list it is in.
 * @param {number} [props.place] Its number in a chart.
 * @param {'album' | 'artist'} [props.on] The page it stands on, where the artist is known.
 */
export default function SongRow({ song, songs, place, on }) {
  const menu = useRef(null)
  const { state, progress } = useSongProgress(song)
  const isIn = state !== 'idle'
  const isOn = state === 'playing' || state === 'loading'
  const plays = song.plays > 0 && `${countFormat.format(song.plays)} ${song.plays === 1 ? 'play' : 'plays'}`

  return (
    <li className={clsx(styles.row, lightClass, isIn && styles['row--in'])} style={lightStyle(song.id)} onContextMenu={(event) => menu.current.openAt(event)}>
      {place && <span className={styles.row__place}>{isIn ? <SoundBars playing={state === 'playing'} /> : place}</span>}

      <button type="button" className={styles.row__play} onClick={() => pressSong(song, songs)} aria-label={`${isOn ? 'Pause' : 'Play'} ${song.title} by ${song.artist.name}`}>
        <span className={styles.row__face}>
          <SongCover song={song} className={styles.row__cover} />
          <span className={clsx(styles.row__icon, isIn && styles['row__icon--shown'])}>
            <PlaySign state={state} size={18} />
          </span>
        </span>
      </button>

      <div className={styles.row__words}>
        <IntentLink href={songPath(song.id)} className={styles.row__title}>
          {song.title}
        </IntentLink>
        <span className={styles.row__under}>
          {!on && (
            <IntentLink href={artistPath(song.artist.id)} className={styles.row__artist}>
              {song.artist.name}
            </IntentLink>
          )}
          {/* Here where the row is narrow, in a place of its own where it is wide */}
          {plays && <span className={styles.row__played}>{plays}</span>}
        </span>
      </div>

      <WaveBars wave={thinned(song.wave)} progress={progress} className={styles.row__wave} />
      <span className={styles.row__plays}>{plays}</span>
      <SongHeart song={song} counted className={styles.row__heart} />
      <span className={styles.row__time}>{clock(song.seconds)}</span>
      <SongMenu ref={menu} song={song} on={on} className={styles.row__more} />
    </li>
  )
}
