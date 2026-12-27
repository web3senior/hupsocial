import { cache } from 'react'
import { notFound } from 'next/navigation'
import { songPath } from '@/config/music'
import pool from '@/lib/db'
import { coverOf } from '@/lib/music/cover'
import { listSongs, readSong } from '@/lib/music/server'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import MusicPage from '../../_components/MusicPage'
import SongDetail from './_components/SongDetail'

export const dynamic = 'force-dynamic'

const MORE_SONGS = 11

// The metadata and the page ask for the same song in one request
const getSong = cache((id) => readSong(pool, id))

export async function generateMetadata({ params }) {
  const { id } = await params
  const song = await getSong(id).catch(() => null)
  if (!song) return { title: 'Song not found', robots: { index: false } }

  const title = `${song.title} by ${song.artist.name}`
  const description = `Listen to “${song.title}”, a song by ${song.ai ? 'the AI artist ' : ''}${song.artist.name} on Hup.`
  // jpeg because several social crawlers still mishandle webp
  const cover = resolveStorageImageUrl(coverOf(song), { width: 512, format: 'jpeg' })
  const images = cover ? [{ url: cover, alt: song.artist.name }] : undefined
  return {
    title,
    description,
    alternates: { canonical: songPath(song.id) },
    openGraph: { type: 'music.song', url: songPath(song.id), siteName: process.env.NEXT_PUBLIC_NAME, locale: 'en_US', title, description, images },
    twitter: { card: 'summary', title, description, images },
  }
}

export default async function SongPage({ params }) {
  const { id } = await params
  const song = await getSong(id)
  if (!song) notFound()
  const { songs } = await listSongs(pool, { artist: song.artist.id, sort: 'popular', limit: MORE_SONGS })

  return (
    <MusicPage inside>
      <SongDetail song={song} more={songs.filter((other) => other.id !== song.id)} />
    </MusicPage>
  )
}
