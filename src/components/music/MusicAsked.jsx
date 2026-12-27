'use client'

/**
 * @file components/music/MusicAsked.jsx
 * @description The window that was asked for in askAbout.js.
 */

import { useEffect, useRef } from 'react'
import dynamic from 'next/dynamic'
import ReportSheet from '@/components/ReportSheet'
import { shutAsked } from './askAbout'

const NewPost = dynamic(() => import('@/components/NewPost'))
const SongEditor = dynamic(() => import('@/app/music/_components/SongEditor'))
const AlbumEditor = dynamic(() => import('@/app/music/_components/AlbumEditor'))
const TipArtist = dynamic(() => import('@/app/music/_components/TipArtist'))
const ArtistTips = dynamic(() => import('@/app/music/_components/ArtistTips'))
const FeatureSong = dynamic(() => import('@/app/music/_components/FeatureSong'))

export default function MusicAsked({ asked }) {
  const report = useRef(null)

  useEffect(() => {
    if (asked.what === 'report') report.current.open(asked.about)
  }, [asked])

  if (asked.what === 'post') return <NewPost song={{ id: asked.song.id }} persistDraft={false} onClose={shutAsked} />
  if (asked.what === 'song') return <SongEditor song={asked.song} onExited={shutAsked} />
  if (asked.what === 'album') return <AlbumEditor album={asked.album} onExited={shutAsked} />
  if (asked.what === 'tip') return <TipArtist artist={asked.artist} song={asked.song} onExited={shutAsked} />
  if (asked.what === 'tips') return <ArtistTips artist={asked.artist} onExited={shutAsked} />
  if (asked.what === 'feature') return <FeatureSong song={asked.song} onExited={shutAsked} />
  return <ReportSheet ref={report} />
}
