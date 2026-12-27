'use client'

import { useRef } from 'react'
import clsx from 'clsx'
import { lightClass, lightStyle } from '@/components/music/light'
import PlaySign from '@/components/music/PlaySign'
import SongCover from '@/components/music/SongCover'
import SongMenu from '@/components/music/SongMenu'
import { WaveBars } from '@/components/music/SongWave'
import IntentLink from '@/components/ui/IntentLink'
import { artistPath, songPath } from '@/config/music'
import { pressSong } from '@/lib/music/player'
import { useSongProgress } from '@/stores/useMusicStore'
import styles from './FeaturedSong.module.scss'

/**
 * A song in the Featured row, as a card in its own light. A press on the card plays it, and the rest of the
 * row after it. A right click opens its menu.
 */
export default function FeaturedSong({ song, songs }) {
  const menu = useRef(null)
  const { state, progress } = useSongProgress(song)
  const isOn = state === 'playing' || state === 'loading'
  const { title, artist, wave } = song
  return (
    <article className={clsx(styles.card, lightClass)} style={lightStyle(song.id)} onContextMenu={(event) => menu.current.openAt(event)}>
      <button type="button" className={styles.card__play} onClick={() => pressSong(song, songs)} aria-label={`${isOn ? 'Pause' : 'Play'} ${title} by ${artist.name}`}>
        <SongCover song={song} large className={styles.card__cover} />
        <span className={styles.card__sign}>
          <PlaySign state={state} size={20} />
        </span>
      </button>
      <div className={styles.card__words}>
        <h3>
          <IntentLink href={songPath(song.id)}>{title}</IntentLink>
        </h3>
        <IntentLink href={artistPath(artist.id)}>{artist.name}</IntentLink>
      </div>
      <SongMenu ref={menu} song={song} className={styles.card__more} />
      <WaveBars wave={wave} progress={progress} className={styles.card__wave} />
    </article>
  )
}
