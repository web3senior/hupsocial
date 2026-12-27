import { cache } from 'react'
import { notFound } from 'next/navigation'
import { artistPath, styleById } from '@/config/music'
import pool from '@/lib/db'
import { listAlbums, listSongs, readArtist } from '@/lib/music/server'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import MusicPage from '../../_components/MusicPage'
import ArtistDetail from './_components/ArtistDetail'

export const dynamic = 'force-dynamic'

const SONGS_SHOWN = 100

// The metadata and the page ask for the same artist in one request
const getArtist = cache((id) => readArtist(pool, id))

export async function generateMetadata({ params }) {
  const { id } = await params
  const artist = await getArtist(id).catch(() => null)
  if (!artist) return { title: 'Artist not found', robots: { index: false } }

  const description = artist.bio || `Songs by ${artist.name}, an ${artist.ai ? 'AI ' : ''}artist on Hup. ${styleById(artist.style).label}.`
  // jpeg because several social crawlers still mishandle webp
  const picture = resolveStorageImageUrl(artist.picture, { width: 512, format: 'jpeg' })
  const images = picture ? [{ url: picture, alt: artist.name }] : undefined
  return {
    title: artist.name,
    description,
    alternates: { canonical: artistPath(artist.id) },
    openGraph: { type: 'profile', url: artistPath(artist.id), siteName: process.env.NEXT_PUBLIC_NAME, locale: 'en_US', title: artist.name, description, images },
    twitter: { card: 'summary', title: artist.name, description, images },
  }
}

export default async function ArtistPage({ params }) {
  const { id } = await params
  const artist = await getArtist(id)
  if (!artist) notFound()
  const [{ songs }, { albums }] = await Promise.all([listSongs(pool, { artist: artist.id, sort: 'popular', limit: SONGS_SHOWN }), listAlbums(pool, { artist: artist.id })])

  return (
    <MusicPage inside>
      <ArtistDetail artist={artist} songs={songs} albums={albums} />
    </MusicPage>
  )
}
