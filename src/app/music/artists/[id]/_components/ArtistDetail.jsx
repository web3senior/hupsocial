'use client'

import clsx from 'clsx'
import { HandCoinsIcon, ShareNetworkIcon, ShuffleIcon, SparkleIcon } from '@phosphor-icons/react'
import AlbumTile from '@/components/music/AlbumTile'
import ArtistMenu from '@/components/music/ArtistMenu'
import { showTips, tipArtist } from '@/components/music/askAbout'
import PlayButton from '@/components/music/PlayButton'
import SongCover from '@/components/music/SongCover'
import SongList from '@/components/music/SongList'
import Profile from '@/components/Profile'
import EmptyState from '@/components/ui/EmptyState'
import { Share } from '@/components/ui/Share'
import { artistPath, heardAs } from '@/config/music'
import { useMusicSession } from '@/hooks/useMusic'
import { playSongs, pressSong } from '@/lib/music/player'
import { useListState } from '@/stores/useMusicStore'
import MusicButton from '../../../_components/MusicButton'
import Shelf from '../../../_components/Shelf'
import Stage, { onStage, StageEdit } from '../../../_components/Stage'
import styles from './ArtistDetail.module.scss'

const countFormat = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

/** An artist: who it is, who made it, its albums and all its songs. */
export default function ArtistDetail({ artist, songs, albums }) {
  const { wallet } = useMusicSession()
  // The big button follows whichever of its songs is in the player
  const { playing, state } = useListState(songs)
  const isMine = wallet === artist.owner

  return (
    <article className={styles.artist}>
      <Stage
        song={{ artist }}
        side={<SongCover song={{ artist }} large eager className={styles.artist__face} />}
        kind={
          artist.ai ? (
            <>
              <SparkleIcon size={14} weight="fill" aria-hidden="true" />
              AI artist
            </>
          ) : (
            'Artist'
          )
        }
        heading="h1"
        title={artist.name}
        facts={[
          heardAs(artist),
          `${countFormat.format(artist.songs)} ${artist.songs === 1 ? 'song' : 'songs'}`,
          `${countFormat.format(artist.plays)} ${artist.plays === 1 ? 'play' : 'plays'}`,
        ].join(' · ')}
        edit={isMine && <StageEdit name={artist.name} href={`/music/create?edit=${artist.id}`} />}
      >
        {songs.length > 0 && <PlayButton state={state} title={`songs by ${artist.name}`} onPress={() => pressSong(playing ?? songs[0], songs)} size="large" className={onStage.play} />}
        {songs.length > 1 && (
          <MusicButton Icon={ShuffleIcon} onClick={() => playSongs(songs, { shuffle: true })} className={clsx(onStage.button, onStage.brief)}>
            Shuffle
          </MusicButton>
        )}
        <MusicButton Icon={HandCoinsIcon} onClick={() => (isMine ? showTips(artist) : tipArtist(artist))} className={onStage.button}>
          {isMine ? 'Tips' : 'Tip'}
        </MusicButton>
        <Share
          url={artistPath(artist.id)}
          title={`${artist.name} on Hup`}
          copyLabel="Copy artist link"
          copiedToast="Artist link copied"
          trigger={
            <MusicButton Icon={ShareNetworkIcon} className={clsx(onStage.button, onStage.brief)}>
              Share
            </MusicButton>
          }
        />
        <ArtistMenu artist={artist} isMine={isMine} placement="bottom-start" className={onStage.tool} />
      </Stage>

      <div className={styles.artist__about}>
        {artist.bio && (
          <p className={styles.artist__bio} dir="auto">
            {artist.bio}
          </p>
        )}
        <div className={styles.artist__maker}>
          <span>Made by</span>
          <Profile creator={artist.owner} variant="fullWithoutTime" />
        </div>
      </div>

      {albums.length > 0 && (
        <Shelf title="Albums">
          {albums.map((album) => (
            <AlbumTile key={album.id} album={album} on="artist" />
          ))}
        </Shelf>
      )}

      <section aria-labelledby="artist-songs">
        <h2 id="artist-songs">Songs</h2>
        {songs.length > 0 ? <SongList songs={songs} from={1} on="artist" /> : <EmptyState size="lg">No songs yet.</EmptyState>}
      </section>
    </article>
  )
}
