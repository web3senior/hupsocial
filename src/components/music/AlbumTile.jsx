'use client'

/**
 * @file components/music/AlbumTile.jsx
 * @description An album as its cover, for a shelf of albums. The button on it plays its songs in their
 * order. A right click opens its menu.
 */

import { useRef } from 'react'
import clsx from 'clsx'
import IntentLink from '@/components/ui/IntentLink'
import { albumPath, artistPath } from '@/config/music'
import { useAlbumPlay } from '@/hooks/useMusic'
import AlbumCover from './AlbumCover'
import AlbumMenu from './AlbumMenu'
import { lightClass, lightStyle } from './light'
import PlayButton from './PlayButton'
import styles from './AlbumTile.module.scss'

/**
 * @param {Object} props
 * @param {Object} props.album
 * @param {'artist'} [props.on] It stands on the page of its artist. There it says how many songs it has,
 * everywhere else whose it is.
 */
export default function AlbumTile({ album, on }) {
  const menu = useRef(null)
  const { state, press } = useAlbumPlay(album.id)
  const { id, title, artist, songs } = album
  return (
    <article className={clsx(styles.tile, lightClass, state !== 'idle' && styles['tile--in'])} style={lightStyle(id)} onContextMenu={(event) => menu.current.openAt(event)}>
      <div className={styles.tile__face}>
        <IntentLink href={albumPath(id)} className={styles.tile__open} tabIndex={-1} aria-hidden="true">
          <AlbumCover album={album} large className={styles.tile__cover} />
        </IntentLink>
        <PlayButton state={state} title={`the album ${title}`} onPress={press} className={styles.tile__play} />
      </div>
      <div className={styles.tile__foot}>
        <div className={styles.tile__words}>
          <IntentLink href={albumPath(id)} className={styles.tile__title}>
            {title}
          </IntentLink>
          {on === 'artist' ? (
            <span className={styles.tile__under}>
              {songs} {songs === 1 ? 'song' : 'songs'}
            </span>
          ) : (
            <IntentLink href={artistPath(artist.id)} className={styles.tile__under}>
              {artist.name}
            </IntentLink>
          )}
        </div>
        <AlbumMenu ref={menu} album={album} on={on} className={styles.tile__more} />
      </div>
    </article>
  )
}
