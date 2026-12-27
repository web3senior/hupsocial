'use client'

import { HeartIcon, ShuffleIcon } from '@phosphor-icons/react'
import PlayButton from '@/components/music/PlayButton'
import SongList, { SongListWaiting } from '@/components/music/SongList'
import { useLikedSongs } from '@/hooks/useMusic'
import { openConnect } from '@/lib/connectDialog'
import { lengthOf } from '@/lib/music/length'
import { playSongs, pressSong } from '@/lib/music/player'
import { useListState } from '@/stores/useMusicStore'
import MusicButton from '../../_components/MusicButton'
import Nothing from '../../_components/Nothing'
import Stage, { onStage } from '../../_components/Stage'
import styles from './LikedSongs.module.scss'

const LIGHT = { '--glow': '#ff3d8b', '--accent': '#7a3cff' }

/** Every song the connected wallet likes, the last one first. */
export default function LikedSongs() {
  const { wallet, songs, isLoading, error } = useLikedSongs()
  const { playing, state } = useListState(songs)

  if (isLoading) return <SongListWaiting rows={6} />
  if (!wallet) {
    return (
      <Nothing Icon={HeartIcon} title="Songs you like stay here" action={<MusicButton strong onClick={() => openConnect()}>Connect a wallet</MusicButton>}>
        Connect your wallet to see them.
      </Nothing>
    )
  }
  if (error) return <Nothing Icon={HeartIcon} title="Your songs did not load">Check your connection and reload the page.</Nothing>
  if (!songs.length) {
    return (
      <Nothing Icon={HeartIcon} title="No liked songs yet" action={<MusicButton href="/music" strong>Find some</MusicButton>}>
        Press the heart on a song, and it waits for you here.
      </Nothing>
    )
  }
  return (
    <div className={styles.liked}>
      <Stage
        light={LIGHT}
        side={
          <span className={styles.liked__sign}>
            <HeartIcon weight="fill" aria-hidden="true" />
          </span>
        }
        kind="Your list"
        title="Liked songs"
        facts={`${songs.length} ${songs.length === 1 ? 'song' : 'songs'} · ${lengthOf(songs)}`}
      >
        <PlayButton state={state} title="the songs you like" onPress={() => pressSong(playing ?? songs[0], songs)} size="large" className={onStage.play} />
        {songs.length > 1 && (
          <MusicButton Icon={ShuffleIcon} onClick={() => playSongs(songs, { shuffle: true })} className={onStage.button}>
            Shuffle
          </MusicButton>
        )}
      </Stage>
      <SongList songs={songs} />
    </div>
  )
}
