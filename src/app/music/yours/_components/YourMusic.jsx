'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import clsx from 'clsx'
import { HandCoinsIcon, MicrophoneStageIcon, PencilSimpleIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react'
import AlbumCover from '@/components/music/AlbumCover'
import { editAlbum, showTips } from '@/components/music/askAbout'
import SongCover from '@/components/music/SongCover'
import { SongListWaiting } from '@/components/music/SongList'
import EmptyState from '@/components/ui/EmptyState'
import { albumPath, artistPath } from '@/config/music'
import { useMine } from '@/hooks/useMusic'
import { leftInWords, mayAdd, whyNoSong } from '@/lib/music/allowance'
import MusicButton from '../../_components/MusicButton'
import Nothing from '../../_components/Nothing'
import RemoveDialog from './RemoveDialog'
import YourSong from './YourSong'
import styles from './YourMusic.module.scss'

const countFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' })

/** What the songs have come to: how many are out, their plays and their likes. */
function Totals({ songs }) {
  const sum = (what) => songs.reduce((all, song) => all + song[what], 0)
  const out = songs.filter(({ status }) => status === 'published').length
  const totals = [
    { count: out, one: 'song out', more: 'songs out' },
    { count: sum('plays'), one: 'play', more: 'plays' },
    { count: sum('likes'), one: 'like', more: 'likes' },
  ]
  return (
    <ul className={styles.totals}>
      {totals.map(({ count, one, more }) => (
        <li key={more}>
          <strong>{countFormat.format(count)}</strong> {count === 1 ? one : more}
        </li>
      ))}
    </ul>
  )
}

/** One of your albums: how many songs it has, and how many of those everyone can hear. */
function YourAlbum({ album, songs, onRemove }) {
  const { id, title, songs: out, status } = album
  const isTakenDown = status === 'hidden'
  const holds = !songs.length ? 'No songs yet' : out < songs.length ? `${out} of ${songs.length} published` : `${out} ${out === 1 ? 'song' : 'songs'}`
  return (
    <li className={styles.cards__one}>
      <AlbumCover album={album} className={clsx(styles.cards__face, styles['cards__face--album'])} />
      <div className={styles.cards__words}>
        {out > 0 ? <Link href={albumPath(id)}>{title}</Link> : <strong>{title}</strong>}
        <span>{isTakenDown ? 'Taken down by Hup' : holds}</span>
      </div>
      {!isTakenDown && (
        <button type="button" className={styles.cards__button} onClick={() => editAlbum(album)} aria-label={`Edit the album ${title}`} title="Edit">
          <PencilSimpleIcon size={18} aria-hidden="true" />
        </button>
      )}
      <button type="button" className={styles.cards__button} onClick={onRemove} aria-label={`Delete the album ${title}`} title="Delete">
        <TrashIcon size={18} aria-hidden="true" />
      </button>
    </li>
  )
}

/** The artists, albums and songs of the signed-in wallet, out or not, and what it may still make. */
export default function YourMusic({ wanted }) {
  const { artists, songs, albums, allowance, isLoading, error, refresh } = useMine()
  const removeRef = useRef(null)
  // A notification about a tip leads here with the artist it was for
  const tipped = useSearchParams().get('tips')

  useEffect(() => {
    const artist = tipped && artists.find(({ id }) => id === Number(tipped))
    if (!artist) return
    showTips(artist)
    // Out of the address, so the next notification opens it again and a reload does not
    window.history.replaceState(null, '', '/music/yours')
  }, [tipped, artists])

  if (error) {
    return (
      <Nothing Icon={MicrophoneStageIcon} title="Your music did not load" action={<MusicButton onClick={() => refresh()}>Try again</MusicButton>}>
        {error.message}
      </Nothing>
    )
  }
  if (isLoading || !allowance) return <SongListWaiting rows={5} />

  // An artist can be made ahead of the next song, but not when there is none to come
  const isOpen = mayAdd(allowance)

  if (!artists.length) {
    return (
      <Nothing
        Icon={MicrophoneStageIcon}
        title={isOpen ? 'Make your first artist' : 'Nothing of yours yet'}
        action={
          isOpen ? (
            <MusicButton href="/music/create" Icon={PlusIcon} strong>
              Make an artist
            </MusicButton>
          ) : (
            <MusicButton href="/music" strong>
              Listen to music
            </MusicButton>
          )
        }
      >
        {isOpen ? 'Give it a name, a face and a voice. Then add songs for everyone on Hup to hear.' : whyNoSong(allowance)}
      </Nothing>
    )
  }

  // An album needs a song that is made
  const mayPutTogether = songs.some(({ status }) => status === 'ready' || status === 'published')

  return (
    <div className={styles.yours}>
      <div className={styles.yours__head}>
        {songs.some(({ status }) => status === 'published') && <Totals songs={songs} />}
        <p>{leftInWords(allowance)}</p>
      </div>

      <section aria-labelledby="your-artists">
        <h2 id="your-artists">{artists.length === 1 ? 'Your artist' : 'Your artists'}</h2>
        <ul className={styles.cards}>
          {artists.map((artist) => (
            <li key={artist.id} className={styles.cards__one}>
              <SongCover song={{ artist }} className={styles.cards__face} />
              <div className={styles.cards__words}>
                <Link href={artistPath(artist.id)}>{artist.name}</Link>
                <span>
                  {artist.songs} {artist.songs === 1 ? 'song' : 'songs'} · {countFormat.format(artist.plays)} {artist.plays === 1 ? 'play' : 'plays'}
                </span>
                {artist.tippedUsd > 0 && <span>{dollars.format(artist.tippedUsd)} in tips</span>}
              </div>
              <button type="button" className={styles.cards__button} onClick={() => showTips(artist)} aria-label={`Tips for ${artist.name}`} title="Tips">
                <HandCoinsIcon size={18} aria-hidden="true" />
              </button>
              <Link href={`/music/create?edit=${artist.id}`} className={styles.cards__button} aria-label={`Edit ${artist.name}`} title="Edit">
                <PencilSimpleIcon size={18} aria-hidden="true" />
              </Link>
              <button type="button" className={styles.cards__button} aria-label={`Delete ${artist.name}`} title="Delete" onClick={() => removeRef.current.openArtist(artist, songs.filter((song) => song.artist.id === artist.id))}>
                <TrashIcon size={18} aria-hidden="true" />
              </button>
            </li>
          ))}
          {isOpen && artists.length < allowance.artistsAllowed && (
            <li>
              <Link href="/music/create?artist=new" className={styles.cards__new}>
                <PlusIcon size={18} weight="bold" aria-hidden="true" />
                Another artist
              </Link>
            </li>
          )}
        </ul>
      </section>

      {(albums.length > 0 || mayPutTogether) && (
        <section aria-labelledby="your-albums">
          <h2 id="your-albums">{albums.length === 1 ? 'Your album' : 'Your albums'}</h2>
          <ul className={styles.cards}>
            {albums.map((album) => (
              <YourAlbum key={album.id} album={album} songs={songs.filter((song) => song.album?.id === album.id)} onRemove={() => removeRef.current.openAlbum(album)} />
            ))}
            {mayPutTogether && (
              <li>
                <button type="button" className={styles.cards__new} onClick={() => editAlbum()}>
                  <PlusIcon size={18} weight="bold" aria-hidden="true" />
                  {albums.length ? 'Another album' : 'Put songs together in an album'}
                </button>
              </li>
            )}
          </ul>
        </section>
      )}

      <section aria-labelledby="your-songs">
        <h2 id="your-songs">Your songs</h2>
        {songs.length ? (
          <ul className={styles.songs}>
            {songs.map((song) => (
              <YourSong key={song.id} song={song} songs={songs} isWanted={song.id === wanted} mayMake={!allowance.why && allowance.paid > 0} onRemove={() => removeRef.current.openSong(song)} />
            ))}
          </ul>
        ) : (
          <EmptyState size="lg">No songs yet. Add one, and it is here in about a minute.</EmptyState>
        )}
      </section>

      <RemoveDialog ref={removeRef} />
    </div>
  )
}
