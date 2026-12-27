'use client'

import { useRef, useState } from 'react'
import clsx from 'clsx'
import { MusicNotesPlusIcon, ShuffleIcon } from '@phosphor-icons/react'
import AlbumCover from '@/components/music/AlbumCover'
import AlbumTile from '@/components/music/AlbumTile'
import ArtistTile from '@/components/music/ArtistTile'
import { featureSong } from '@/components/music/askAbout'
import PlayButton from '@/components/music/PlayButton'
import SongCover from '@/components/music/SongCover'
import SongDeck from '@/components/music/SongDeck'
import SongHeart from '@/components/music/SongHeart'
import SongList, { SongListWaiting } from '@/components/music/SongList'
import SongMenu from '@/components/music/SongMenu'
import SongTile from '@/components/music/SongTile'
import EmptyState from '@/components/ui/EmptyState'
import IntentLink from '@/components/ui/IntentLink'
import { albumPath, artistPath, heardAs, MUSIC_PATH, songPath } from '@/config/music'
import { useBlockedUsers } from '@/hooks/useBlockedUsers'
import { MUSIC_SPOTS, useAlbums, useArtists, useMusicSession, useSongs } from '@/hooks/useMusic'
import { SPOT_PRICE, useSpotOffer } from '@/hooks/useSpots'
import { offerInWords } from '@/lib/music/allowance'
import { formatLength } from '@/lib/music/length'
import { openPlayer, playSongs, pressSong } from '@/lib/music/player'
import { formatVoiceDuration as clock } from '@/lib/voiceMessage'
import { useSongState } from '@/stores/useMusicStore'
import FeaturedSong from './FeaturedSong'
import MusicButton from './MusicButton'
import { useMayAdd, useMusicOffer } from './MusicDoor'
import { useMusicSearch } from './MusicSearch'
import Nothing from './Nothing'
import Shelf from './Shelf'
import Stage, { onStage } from './Stage'
import styles from './MusicHome.module.scss'

const SHELF_LENGTH = 12
const CHART_LENGTH = 10
// With fewer songs than this a shelf and a chart would show the same ones twice
const FEW_SONGS = 6

const countFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

/** The songs of one artist among those the page has, each once. */
const songsBy = (artist, songs) => [...new Map(songs.map((song) => [song.id, song])).values()].filter((song) => song.artist.id === artist.id)

/** Every song, album and artist that is out, or those that a search leaves. */
export default function MusicHome(atFirst) {
  const search = useMusicSearch()
  return search ? <Found search={search} /> : <Discover {...atFirst} />
}

function Discover({ featured: featuredAtFirst, fresh: freshAtFirst, popular: popularAtFirst, artists: artistsAtFirst, albums: albumsAtFirst }) {
  const mayAdd = useMayAdd()
  const { isBlocked } = useBlockedUsers()
  const spots = useSongs({ sort: 'featured' }, featuredAtFirst)
  const fresh = useSongs({ sort: 'new' }, freshAtFirst)
  const popular = useSongs({ sort: 'popular' }, popularAtFirst)
  const everyArtist = useArtists('', artistsAtFirst)
  const everyAlbum = useAlbums({}, albumsAtFirst)

  const shown = (things) => things.filter(({ owner }) => !isBlocked(owner))
  const featured = shown(spots.songs)
  const chart = shown(popular.songs)
  const newest = shown(fresh.songs)
  const artists = shown(everyArtist.artists)
  const albums = shown(everyAlbum.albums)
  const [top] = chart
  const isSmall = !fresh.hasMore && newest.length < FEW_SONGS
  const others = newest.filter(({ id }) => id !== top?.id)
  const all = [...chart, ...newest]

  if (!newest.length) {
    if (fresh.isLoading) return <SongListWaiting rows={8} />
    return (
      <Nothing
        Icon={MusicNotesPlusIcon}
        title={fresh.error ? 'The music did not load' : 'No songs yet'}
        action={
          !fresh.error &&
          mayAdd && (
            <MusicButton href="/music/create" strong>
              Add the first one
            </MusicButton>
          )
        }
      >
        {fresh.error ? 'Check your connection and reload the page.' : mayAdd ? 'Add a song, and yours is the first one here.' : 'The first ones are on their way.'}
      </Nothing>
    )
  }

  return (
    <div className={styles.home}>
      {top && <TopSong song={top} songs={chart} />}
      {featured.length > 0 && <Featured songs={featured} />}

      {!isSmall && (
        <>
          <Shelf title="New songs">
            {newest.slice(0, SHELF_LENGTH).map((song) => (
              <SongTile key={song.id} song={song} songs={newest} />
            ))}
          </Shelf>
          <Albums albums={albums} />
          <Chart songs={chart} hasMore={popular.hasMore} showMore={popular.showMore} isLoadingMore={popular.isLoadingMore} />
        </>
      )}
      {isSmall && others.length > 0 && (
        <section className={styles.part} aria-labelledby="music-more">
          <h2 id="music-more">More songs</h2>
          <SongList songs={others} queue={newest} />
        </section>
      )}
      {isSmall && <Albums albums={albums} />}

      {artists.length > 1 && (
        <Shelf title="Artists" small>
          {artists.map((artist) => (
            <ArtistTile key={artist.id} artist={artist} songs={songsBy(artist, all)} />
          ))}
        </Shelf>
      )}
      {(artists.length === 1 || albums.length === 1 || (isSmall && mayAdd)) && (
        <div className={styles.cards}>
          {albums.length === 1 && <OnlyAlbum album={albums[0]} />}
          {artists.length === 1 && <OnlyArtist artist={artists[0]} />}
          {isSmall && mayAdd && <Invitation />}
        </div>
      )}
    </div>
  )
}

/** To add songs, while there are too few to fill the page. */
function Invitation() {
  const offer = useMusicOffer()
  return (
    <section className={styles.card} aria-labelledby="music-add">
      <span className={styles.card__sign}>
        <MusicNotesPlusIcon size={34} aria-hidden="true" />
      </span>
      <div className={styles.card__words}>
        <h2 id="music-add">Add a song of your own</h2>
        <p>Give your artist a name, a face and a voice. Then {offer ? offerInWords(offer) : 'give it songs'}.</p>
      </div>
      <MusicButton href="/music/create" className={styles.card__button}>
        Start
      </MusicButton>
    </section>
  )
}

/** The first song of the chart, with a record that can be played right here. */
function TopSong({ song, songs }) {
  const menu = useRef(null)
  const state = useSongState(song.id)
  const { artist, plays, seconds } = song
  return (
    <Stage
      song={song}
      record
      side={
        <div className={styles.deck}>
          <SongDeck song={song} songs={songs} onCover={openPlayer} priority />
        </div>
      }
      kind="Popular right now"
      title={
        <IntentLink href={songPath(song.id)} dir="auto">
          {song.title}
        </IntentLink>
      }
      facts={
        <>
          <IntentLink href={artistPath(artist.id)}>
            <strong>
              <bdi>{artist.name}</bdi>
            </strong>
          </IntentLink>
          {plays > 0 && ` · ${countFormat.format(plays)} ${plays === 1 ? 'play' : 'plays'}`}
          {` · ${clock(seconds)}`}
        </>
      }
      onContextMenu={(event) => menu.current.openAt(event)}
    >
      <PlayButton state={state} title={song.title} onPress={() => pressSong(song, songs)} size="large" className={onStage.play} />
      {songs.length > 1 && (
        <MusicButton Icon={ShuffleIcon} onClick={() => playSongs(songs, { shuffle: true })} className={onStage.button}>
          Shuffle all
        </MusicButton>
      )}
      <SongHeart song={song} counted className={onStage.tool} />
      <SongMenu ref={menu} song={song} placement="bottom-start" className={onStage.tool} />
    </Stage>
  )
}

/** Songs whose makers paid for a spot at the top. Which of them comes first changes every hour. */
function Featured({ songs }) {
  const { wallet } = useMusicSession()
  const { isOpen } = useSpotOffer(MUSIC_SPOTS)
  const { songs: yours } = useSongs(wallet ? { owner: wallet } : null)
  const mayBuy = isOpen && yours.some(({ owner }) => owner === wallet)
  return (
    <Shelf
      title="Featured"
      tag="Paid spots"
      wide
      action={
        mayBuy && (
          <button type="button" className={styles.offer} onClick={() => featureSong()}>
            Feature yours for {SPOT_PRICE}
          </button>
        )
      }
    >
      {songs.map((song) => (
        <FeaturedSong key={song.id} song={song} songs={songs} />
      ))}
    </Shelf>
  )
}

/** The songs played most, in two columns where there is room, with the numbers going on in the second. */
function Chart({ songs, hasMore, showMore, isLoadingMore }) {
  const [isLong, setLong] = useState(false)
  const shown = isLong ? songs : songs.slice(0, CHART_LENGTH)
  const half = Math.ceil(shown.length / 2)
  const columns = [shown.slice(0, half), shown.slice(half)].filter((column) => column.length > 0)
  const more = isLong ? hasMore : hasMore || songs.length > CHART_LENGTH
  return (
    <section className={styles.part} aria-labelledby="music-popular">
      <h2 id="music-popular">Popular</h2>
      <div className={styles.chart}>
        {columns.map((column, index) => (
          <SongList key={index} songs={column} queue={songs} from={1 + index * half} />
        ))}
      </div>
      {more && (
        <MusicButton
          busy={isLoadingMore}
          onClick={() => {
            if (isLong) showMore()
            setLong(true)
          }}
        >
          Show more
        </MusicButton>
      )}
    </section>
  )
}

/** One alone has a card of its own under the songs (OnlyAlbum). */
function Albums({ albums }) {
  return (
    albums.length > 1 && (
      <Shelf title="Albums">
        {albums.map((album) => (
          <AlbumTile key={album.id} album={album} />
        ))}
      </Shelf>
    )
  )
}

function OnlyAlbum({ album }) {
  const { id, title, artist, songs, seconds } = album
  return (
    <section className={styles.card} aria-labelledby="music-album">
      <AlbumCover album={album} large className={clsx(styles.card__face, styles['card__face--album'])} />
      <div className={styles.card__words}>
        <h2 id="music-album" dir="auto">
          {title}
        </h2>
        <p>Album by {artist.name}</p>
        <p>
          {songs} {songs === 1 ? 'song' : 'songs'} · {formatLength(seconds)}
        </p>
      </div>
      <MusicButton href={albumPath(id)} className={styles.card__button}>
        Open the album
      </MusicButton>
    </section>
  )
}

/** While Hup has one artist, there is room to say who it is. */
function OnlyArtist({ artist }) {
  return (
    <section className={styles.card} aria-labelledby="music-artist">
      <SongCover song={{ artist }} large className={styles.card__face} />
      <div className={styles.card__words}>
        <h2 id="music-artist">Meet {artist.name}</h2>
        {artist.bio && <p dir="auto">{artist.bio}</p>}
        <p>{heardAs(artist)}</p>
      </div>
      <MusicButton href={artistPath(artist.id)} className={styles.card__button}>
        See the artist
      </MusicButton>
    </section>
  )
}

/** What a search leaves. */
function Found({ search }) {
  const { isBlocked } = useBlockedUsers()
  const found = useSongs({ sort: 'popular', search })
  const foundArtists = useArtists(search)
  const foundAlbums = useAlbums({ search })
  const shown = (things) => things.filter(({ owner }) => !isBlocked(owner))
  const songs = shown(found.songs)
  const artists = shown(foundArtists.artists)
  const albums = shown(foundAlbums.albums)
  const isLoading = found.isLoading || foundArtists.isLoading || foundAlbums.isLoading

  if (!songs.length && !artists.length && !albums.length && !isLoading) {
    return (
      <Nothing Icon={MusicNotesPlusIcon} title={found.error ? 'The songs did not load' : `Nothing for “${search}”`} action={<MusicButton href={MUSIC_PATH}>See all music</MusicButton>}>
        {found.error ? 'Check your connection and try again.' : 'Try fewer letters, or the name of an artist or an album.'}
      </Nothing>
    )
  }
  return (
    <div className={styles.home}>
      {artists.length > 0 && (
        <Shelf title="Artists" small>
          {artists.map((artist) => (
            <ArtistTile key={artist.id} artist={artist} songs={songsBy(artist, songs)} />
          ))}
        </Shelf>
      )}
      {albums.length > 0 && (
        <Shelf title="Albums">
          {albums.map((album) => (
            <AlbumTile key={album.id} album={album} />
          ))}
        </Shelf>
      )}
      <section className={styles.part} aria-labelledby="music-found">
        <h2 id="music-found">Songs</h2>
        {songs.length > 0 ? <SongList songs={songs} /> : found.isLoading ? <SongListWaiting /> : <EmptyState size="lg">No song has these words.</EmptyState>}
        {found.hasMore && (
          <MusicButton onClick={found.showMore} busy={found.isLoadingMore}>
            Show more
          </MusicButton>
        )}
      </section>
    </div>
  )
}
