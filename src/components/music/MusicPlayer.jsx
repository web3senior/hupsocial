'use client'

/**
 * @file components/music/MusicPlayer.jsx
 * @description The music player as it is seen: the bar, and the window it opens into. Hup Island has
 * the whole window and its own sound, so there the music waits, out of sight.
 */

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { pause } from '@/lib/music/player'
import MusicBar from './MusicBar'
import MusicSheet from './MusicSheet'

export default function MusicPlayer({ song, shown }) {
  const isIsland = usePathname() === '/islands'

  useEffect(() => {
    if (isIsland) pause()
  }, [isIsland])

  return (
    <>
      <MusicBar song={song} shown={shown && !isIsland} />
      <MusicSheet song={song} />
    </>
  )
}
