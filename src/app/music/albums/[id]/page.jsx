import { cache } from 'react'
import { notFound } from 'next/navigation'
import { albumPath } from '@/config/music'
import pool from '@/lib/db'
import { listAlbums, readAlbum } from '@/lib/music/server'
import { resolveStorageImageUrl } from '@/lib/storageHelper'
import MusicPage from '../../_components/MusicPage'
import AlbumDetail from './_components/AlbumDetail'

export const dynamic = 'force-dynamic'

const MORE_ALBUMS = 13

// The metadata and the page ask for the same album in one request
const getAlbum = cache((id) => readAlbum(pool, id))

export async function generateMetadata({ params }) {
  const { id } = await params
  const found = await getAlbum(id).catch(() => null)
  if (!found) return { title: 'Album not found', robots: { index: false } }

  const { artist, picture, title: name } = found.album
  const isMadeWithAi = found.songs.every(({ ai }) => ai)
  const title = `${name} by ${artist.name}`
  const description = `Listen to “${name}”, an album by ${isMadeWithAi ? 'the AI artist ' : ''}${artist.name} on Hup.`
  // jpeg because several social crawlers still mishandle webp
  const cover = resolveStorageImageUrl(picture ?? artist.picture, { width: 512, format: 'jpeg' })
  const images = cover ? [{ url: cover, alt: name }] : undefined
  return {
    title,
    description,
    alternates: { canonical: albumPath(id) },
    openGraph: { type: 'music.album', url: albumPath(id), siteName: process.env.NEXT_PUBLIC_NAME, locale: 'en_US', title, description, images },
    twitter: { card: 'summary', title, description, images },
  }
}

export default async function AlbumPage({ params }) {
  const { id } = await params
  const found = await getAlbum(id)
  if (!found) notFound()
  const { albums } = await listAlbums(pool, { artist: found.album.artist.id, limit: MORE_ALBUMS })

  return (
    <MusicPage inside>
      <AlbumDetail album={found.album} songs={found.songs} more={albums.filter((other) => other.id !== found.album.id)} />
    </MusicPage>
  )
}
