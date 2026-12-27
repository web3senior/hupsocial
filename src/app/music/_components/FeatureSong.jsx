'use client'

/**
 * @file app/music/_components/FeatureSong.jsx
 * @description The window in which somebody pays for a spot in the Featured row of Music for a song they made.
 */

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import SongCover from '@/components/music/SongCover'
import SpotSheet from '@/components/SpotSheet'
import { MUSIC_SPOTS, useMusicRefresh, useMusicSession, useSongs } from '@/hooks/useMusic'
import { spotDay } from '@/hooks/useSpots'
import styles from './FeatureSong.module.scss'

/**
 * @param {Object} props
 * @param {Object | null} props.song Without one, they choose from the songs they have out.
 * @param {() => void} props.onExited
 */
export default function FeatureSong({ song: wanted, onExited }) {
  const router = useRouter()
  const sheet = useRef(null)
  const { wallet } = useMusicSession()
  const refresh = useMusicRefresh()
  const { songs } = useSongs(wanted ? null : { owner: wallet })
  const [pickedId, setPickedId] = useState(null)
  // To begin with one that has no spot. It stays when the list is read again
  const first = songs.find(({ featuredUntil }) => !featuredUntil) ?? songs[0]
  if (first && pickedId === null) setPickedId(first.id)
  const song = wanted ?? songs.find(({ id }) => id === pickedId) ?? first

  useEffect(() => sheet.current.open(), [])

  return (
    <SpotSheet
      ref={sheet}
      className={styles.sheet}
      spots={MUSIC_SPOTS}
      subject={song && { body: { songId: song.id }, name: song.title, art: <SongCover song={song} className={styles.cover} />, featuredUntil: song.featuredUntil }}
      pick={
        songs.length > 1 && {
          label: 'Song',
          value: song.id,
          options: songs.map(({ id, title, featuredUntil }) => ({ value: id, label: title, note: featuredUntil ? `Featured until ${spotDay(featuredUntil)}` : undefined })),
          onChange: (event) => setPickedId(Number(event.target.value)),
        }
      }
      wallet={wallet}
      thing="song"
      page="Music"
      note="The row says that its spots are paid."
      onBought={async () => {
        await refresh()
        // The page of the song comes from the server
        router.refresh()
      }}
      onExited={onExited}
    />
  )
}
