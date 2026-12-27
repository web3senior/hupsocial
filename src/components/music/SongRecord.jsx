'use client'

/**
 * @file components/music/SongRecord.jsx
 * @description A song as a record with its wave under it.
 */

import { seek } from '@/lib/music/player'
import { useSongProgress } from '@/stores/useMusicStore'
import SongDeck from './SongDeck'
import SongWave from './SongWave'

/**
 * @param {Object} props
 * @param {Object} props.song
 * @param {Object[]} [props.songs] As SongDeck takes them, and the next two.
 * @param {() => void} [props.onCover]
 * @param {boolean} [props.priority]
 * @param {React.ReactNode} [props.hint] Stands between the two times.
 * @param {React.ReactNode} [props.children] Stands between the record and the wave.
 */
export default function SongRecord({ song, songs, onCover, priority, hint, children }) {
  const { state, time, progress } = useSongProgress(song)
  return (
    <>
      <SongDeck song={song} songs={songs} onCover={onCover} priority={priority} />
      {children}
      <SongWave wave={song.wave} time={time} progress={progress} duration={song.seconds} disabled={state === 'idle'} onSeek={seek}>
        {hint}
      </SongWave>
    </>
  )
}
