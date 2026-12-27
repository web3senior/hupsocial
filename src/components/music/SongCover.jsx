'use client'

/**
 * @file components/music/SongCover.jsx
 * @description The cover of a song: the picture made for it, or its artist's in the song's own light, or
 * the artist's first letter where there is no picture. It fills the box it is given.
 */

import clsx from 'clsx'
import { coverOf, hasOwnCover } from '@/lib/music/cover'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import { lightClass, lightStyle } from './light'
import { useUnbroken } from './useUnbroken'
import styles from './SongCover.module.scss'

// Two sizes for the whole app, so a picture is prepared and loaded twice at most
export const SMALL_PIXELS = 128
export const LARGE_PIXELS = 512

/**
 * @param {Object} props
 * @param {{ id?: number, cover?: string | null, artist: { name: string, picture: string | null } }} props.song
 * @param {boolean} [props.large] For more than 64 pixels.
 * @param {boolean} [props.eager] Loads at once.
 * @param {string} [props.className]
 */
export default function SongCover({ song, large = false, eager = false, className }) {
  const picture = useUnbroken(resolveStorageImageUrl(coverOf(song), { width: large ? LARGE_PIXELS : SMALL_PIXELS, still: true }))

  return (
    <span className={clsx(styles.cover, hasOwnCover(song) && styles['cover--own'], lightClass, className)} style={lightStyle(song.id)}>
      {picture ? (
        <img {...picture} alt="" draggable={false} loading={eager ? 'eager' : 'lazy'} fetchPriority={eager ? 'high' : 'auto'} decoding="async" />
      ) : (
        <span className={styles.cover__letter} aria-hidden="true">
          {Array.from(song.artist.name)[0]}
        </span>
      )}
    </span>
  )
}
