'use client'

import clsx from 'clsx'
import { PlayIcon, ShuffleIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import Shelf from '@/app/music/_components/Shelf'
import AlbumTile from '@/components/music/AlbumTile'
import SongCover from '@/components/music/SongCover'
import SongList, { SongListWaiting } from '@/components/music/SongList'
import IntentLink from '@/components/ui/IntentLink'
import { artistPath, styleById } from '@/config/music'
import { useAlbums, useSongs } from '@/hooks/useMusic'
import { playSongs } from '@/lib/music/player'
import styles from './ProfileMusic.module.scss'

/**
 * Somebody's artists, their albums and the songs they have out, newest first. The tab is only there for people
 * who have some, so there is nothing to say about having none.
 * @param {Object} props
 * @param {string} props.owner The profile's wallet, as useArtistsOf() takes it.
 * @param {Object[]} props.artists From useArtistsOf().
 * @param {boolean} [props.isOwn] The viewer's own profile.
 */
export default function ProfileMusic({ owner, artists, isOwn = false }) {
  const { songs, hasMore, showMore, isLoading, isLoadingMore, error } = useSongs({ sort: 'new', owner })
  const { albums } = useAlbums({ owner })

  return (
    <div className={styles.music}>
      <ul className={styles.music__artists} aria-label="Artists">
        {artists.map((artist) => (
          <li key={artist.id}>
            <IntentLink href={artistPath(artist.id)} className={styles.music__artist}>
              <SongCover song={{ artist }} className={styles.music__face} />
              <span className={styles.music__words}>
                <strong>{artist.name}</strong>
                <span>
                  {styleById(artist.style).label} · {artist.songs} {artist.songs === 1 ? 'song' : 'songs'}
                </span>
              </span>
            </IntentLink>
          </li>
        ))}
      </ul>

      {albums.length > 0 && (
        <Shelf title="Albums">
          {albums.map((album) => (
            <AlbumTile key={album.id} album={album} />
          ))}
        </Shelf>
      )}

      {songs.length > 0 ? (
        <>
          <div className={styles.music__actions}>
            <button type="button" className={clsx(styles.music__button, styles['music__button--strong'])} onClick={() => playSongs(songs, { first: songs[0].id, shuffle: false })}>
              <PlayIcon size={16} weight="fill" aria-hidden="true" />
              Play all
            </button>
            {songs.length > 1 && (
              <button type="button" className={styles.music__button} onClick={() => playSongs(songs, { shuffle: true })}>
                <ShuffleIcon size={16} weight="bold" aria-hidden="true" />
                Shuffle
              </button>
            )}
            {isOwn && (
              <IntentLink href="/music/yours" className={styles.music__manage}>
                Manage
              </IntentLink>
            )}
          </div>
          <SongList songs={songs} />
          {hasMore && (
            <button type="button" className={styles.music__button} onClick={isLoadingMore ? undefined : showMore} aria-disabled={isLoadingMore || undefined}>
              {isLoadingMore && <Spinner size={16} color="currentColor" />}
              Show more
            </button>
          )}
        </>
      ) : isLoading ? (
        <SongListWaiting rows={5} />
      ) : (
        <p className={styles.music__nothing}>{error ? 'The songs did not load. Check your connection and try again.' : 'No songs out right now.'}</p>
      )}
    </div>
  )
}
