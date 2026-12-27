'use client'

import clsx from 'clsx'
import { ShareNetworkIcon, ShuffleIcon, SparkleIcon } from '@phosphor-icons/react'
import AlbumCover from '@/components/music/AlbumCover'
import AlbumMenu from '@/components/music/AlbumMenu'
import AlbumTile from '@/components/music/AlbumTile'
import { editAlbum } from '@/components/music/askAbout'
import PlayButton from '@/components/music/PlayButton'
import SongList from '@/components/music/SongList'
import Profile from '@/components/Profile'
import IntentLink from '@/components/ui/IntentLink'
import { Share } from '@/components/ui/Share'
import { albumPath, artistPath } from '@/config/music'
import { useMusicSession } from '@/hooks/useMusic'
import { formatLength } from '@/lib/music/length'
import { playSongs, pressSong } from '@/lib/music/player'
import { useListState } from '@/stores/useMusicStore'
import MusicButton from '../../../_components/MusicButton'
import Shelf from '../../../_components/Shelf'
import Stage, { onStage, StageEdit } from '../../../_components/Stage'
import styles from './AlbumDetail.module.scss'

const yearFormat = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'UTC' })

/**
 * An album: its cover with the record in it, and its songs in their order.
 * @param {Object} props
 * @param {Object} props.album
 * @param {Object[]} props.songs
 * @param {Object[]} props.more Other albums of the artist.
 */
export default function AlbumDetail({ album, songs, more }) {
  const { id, title, picture, artist, owner, publishedAt, seconds } = album
  const { wallet } = useMusicSession()
  // The big button follows whichever of its songs is in the player
  const { playing, state } = useListState(songs)
  const madeWithAi = songs.filter(({ ai }) => ai).length

  return (
    <article className={styles.album}>
      <Stage
        song={{ id, cover: picture, artist }}
        side={
          <div className={clsx(styles.album__sleeve, playing && styles['album__sleeve--out'], state === 'playing' && styles['album__sleeve--playing'])}>
            <span className={styles.album__disc} aria-hidden="true" />
            <AlbumCover album={album} large eager className={styles.album__cover} />
          </div>
        }
        kind="Album"
        heading="h1"
        title={<span dir="auto">{title}</span>}
        facts={
          <>
            <IntentLink href={artistPath(artist.id)}>
              <strong>
                <bdi>{artist.name}</bdi>
              </strong>
            </IntentLink>
            {` · ${yearFormat.format(publishedAt * 1000)} · ${songs.length} ${songs.length === 1 ? 'song' : 'songs'} · ${formatLength(seconds)}`}
          </>
        }
        edit={wallet === owner && <StageEdit name={title} onClick={() => editAlbum(album)} />}
      >
        <PlayButton state={state} title={`the album ${title}`} onPress={() => pressSong(playing ?? songs[0], songs)} size="large" className={onStage.play} />
        {songs.length > 1 && (
          <MusicButton Icon={ShuffleIcon} onClick={() => playSongs(songs, { shuffle: true })} className={onStage.button}>
            Shuffle
          </MusicButton>
        )}
        <Share
          url={albumPath(id)}
          title={`“${title}” by ${artist.name}`}
          copyLabel="Copy album link"
          copiedToast="Album link copied"
          trigger={
            <MusicButton Icon={ShareNetworkIcon} className={onStage.button}>
              Share
            </MusicButton>
          }
        />
        <AlbumMenu album={album} on="album" placement="bottom-start" className={onStage.tool} />
      </Stage>

      <SongList songs={songs} from={1} on="album" />

      <div className={styles.album__about}>
        <div className={styles.album__maker}>
          <span>Made by</span>
          <Profile creator={owner} variant="fullWithoutTime" />
        </div>
        {madeWithAi > 0 && (
          <span className={styles.album__sign}>
            <SparkleIcon size={14} weight="fill" aria-hidden="true" />
            {madeWithAi === songs.length ? 'Made with AI' : 'Some songs made with AI'}
          </span>
        )}
      </div>

      {more.length > 0 && (
        <Shelf title={`More by ${artist.name}`}>
          {more.map((other) => (
            <AlbumTile key={other.id} album={other} on="artist" />
          ))}
        </Shelf>
      )}
    </article>
  )
}
