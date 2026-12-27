'use client'

/**
 * @file components/music/AlbumCover.jsx
 * @description The cover of an album: the picture it was given, or one made here from the face of its
 * artist in the album's two colours, with its name at the top of the sleeve. It fills the box it is given,
 * and a small one has room for the first letter only.
 */

import clsx from 'clsx'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import { lightClass, lightStyle } from './light'
import SongCover, { LARGE_PIXELS, SMALL_PIXELS } from './SongCover'
import { useUnbroken } from './useUnbroken'
import styles from './AlbumCover.module.scss'

/**
 * @param {Object} props
 * @param {{ id?: number, title: string, picture: string | null, artist: { name: string, picture: string | null } }} props.album
 * @param {boolean} [props.large] For more than 64 pixels.
 * @param {boolean} [props.eager] Loads at once.
 * @param {string} [props.className]
 */
export default function AlbumCover({ album, large = false, eager = false, className }) {
  const { id, title, picture, artist } = album
  const face = useUnbroken(resolveStorageImageUrl(artist.picture, { width: large ? LARGE_PIXELS : SMALL_PIXELS, still: true }))

  if (picture) return <SongCover song={{ id, cover: picture, artist }} large={large} eager={eager} className={className} />
  return (
    <span className={clsx(styles.cover, lightClass, className)} style={lightStyle(id)} aria-hidden="true">
      {face && <img {...face} alt="" draggable={false} loading={eager ? 'eager' : 'lazy'} decoding="async" />}
      <span className={styles.cover__name} dir="auto">
        {title}
      </span>
      {!face && <span className={styles.cover__letter}>{Array.from(title)[0]}</span>}
    </span>
  )
}
