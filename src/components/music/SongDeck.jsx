'use client'

/**
 * @file components/music/SongDeck.jsx
 * @description A song as a record that plays in the one music player, so it turns here whenever that
 * plays this song, and lies still otherwise. It is as large as the box it stands in allows, which has
 * to be a container for `cqi`.
 */

import { hold, letGo, pause, pressSong, readProgress } from '@/lib/music/player'
import { useSongProgress } from '@/stores/useMusicStore'
import RecordDeck from './RecordDeck'

/**
 * @param {Object} props
 * @param {Object} props.song
 * @param {Object[]} [props.songs] The list it is in, which plays on after it.
 * @param {() => void} [props.onCover] A press on the small cover beside the record. Without it, it pauses.
 * @param {boolean} [props.priority] Its cover loads at once.
 */
export default function SongDeck({ song, songs, onCover = pause, priority = false }) {
  const { state, time, progress } = useSongProgress(song)
  return (
    <RecordDeck
      song={song}
      // It comes out with the press, before the song has loaded, and goes back in at the end
      out={state === 'loading' || state === 'playing' || time > 0}
      playing={state === 'playing'}
      progress={progress}
      read={readProgress}
      priority={priority}
      onPlay={() => pressSong(song, songs)}
      onPause={pause}
      onCover={onCover}
      onHold={hold}
      onLetGo={letGo}
    />
  )
}
