'use client'

/**
 * @file components/music/ArtistTile.jsx
 * @description An artist as a round picture with a name, and a button that plays its songs.
 */

import IntentLink from '@/components/ui/IntentLink'
import { artistPath, styleById } from '@/config/music'
import { pressSong } from '@/lib/music/player'
import { useListState } from '@/stores/useMusicStore'
import PlayButton from './PlayButton'
import SongCover from './SongCover'
import styles from './ArtistTile.module.scss'

const NONE = []

/**
 * @param {Object} props
 * @param {Object} props.artist
 * @param {Object[]} [props.songs] Its songs, as far as the page has them. Without any, there is no button.
 */
export default function ArtistTile({ artist, songs = NONE }) {
  const { playing, state } = useListState(songs)
  return (
    <article className={styles.artist} data-in={playing ? '' : undefined}>
      <div className={styles.artist__picture}>
        <SongCover song={{ artist }} large className={styles.artist__face} />
        {songs.length > 0 && <PlayButton state={state} title={`songs by ${artist.name}`} onPress={() => pressSong(playing ?? songs[0], songs)} className={styles.artist__play} />}
      </div>
      <IntentLink href={artistPath(artist.id)} className={styles.artist__name}>
        {artist.name}
      </IntentLink>
      <span className={styles.artist__style}>{styleById(artist.style).label}</span>
    </article>
  )
}
