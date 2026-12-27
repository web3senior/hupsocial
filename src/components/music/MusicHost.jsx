'use client'

/**
 * @file components/music/MusicHost.jsx
 * @description Where the music player lives, once for the whole app, so a song goes on from page to
 * page. It loads with the first song somebody plays.
 */

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { useCurrentSong } from '@/stores/useMusicStore'
import { useAsked } from './askAbout'

const MusicPlayer = dynamic(() => import('./MusicPlayer'), { ssr: false })
const MusicAsked = dynamic(() => import('./MusicAsked'), { ssr: false })

export default function MusicHost() {
  const song = useCurrentSong()
  // The bar still shows the last song while it leaves
  const [last, setLast] = useState(null)
  if (song && song !== last) setLast(song)
  const asked = useAsked((now) => now.asked)

  return (
    <>
      {last && <MusicPlayer song={song ?? last} shown={Boolean(song)} />}
      {asked && <MusicAsked asked={asked} />}
    </>
  )
}
