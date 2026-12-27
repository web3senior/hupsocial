'use client'

/**
 * @file components/music/SongTile.jsx
 * @description A song as its cover, for a shelf of songs. Its record looks out while it plays or a
 * mouse is over it. A right click opens its menu.
 */

import { useRef } from 'react'
import clsx from 'clsx'
import IntentLink from '@/components/ui/IntentLink'
import { artistPath, songPath } from '@/config/music'
import { pressSong } from '@/lib/music/player'
import { useSongState } from '@/stores/useMusicStore'
import { lightClass, lightStyle } from './light'
import PlayButton from './PlayButton'
import SongCover from './SongCover'
import SongMenu from './SongMenu'
import styles from './SongTile.module.scss'

export default function SongTile({ song, songs, eager = false }) {
  const menu = useRef(null)
  const state = useSongState(song.id)
  return (
    <article
      className={clsx(styles.tile, lightClass, state !== 'idle' && styles['tile--in'], state === 'playing' && styles['tile--playing'])}
      style={lightStyle(song.id)}
      onContextMenu={(event) => menu.current.openAt(event)}
    >
      <div className={styles.tile__face}>
        <span className={styles.tile__disc} aria-hidden="true" />
        <IntentLink href={songPath(song.id)} className={styles.tile__open} tabIndex={-1} aria-hidden="true">
          <SongCover song={song} large eager={eager} className={styles.tile__cover} />
        </IntentLink>
        <PlayButton state={state} title={`${song.title} by ${song.artist.name}`} onPress={() => pressSong(song, songs)} className={styles.tile__play} />
      </div>
      <div className={styles.tile__foot}>
        <div className={styles.tile__words}>
          <IntentLink href={songPath(song.id)} className={styles.tile__title}>
            {song.title}
          </IntentLink>
          <IntentLink href={artistPath(song.artist.id)} className={styles.tile__artist}>
            {song.artist.name}
          </IntentLink>
        </div>
        <SongMenu ref={menu} song={song} className={styles.tile__more} />
      </div>
    </article>
  )
}
