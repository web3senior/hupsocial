import pool from '@/lib/db'
import { listAlbums, listArtists, listSongs } from '@/lib/music/server'
import MusicHome from './_components/MusicHome'
import MusicPage from './_components/MusicPage'
import MusicSearch from './_components/MusicSearch'

export const metadata = {
  title: 'Music',
  description: 'Songs that people on Hup made, with AI or on their own. Listen, like them, and add yours.',
  alternates: { canonical: '/music' },
}

export const dynamic = 'force-dynamic'

export default async function Music() {
  // The page asks again from the browser, so a database hiccup here costs a skeleton and no more
  const [featured, fresh, popular, artists, albums] = await Promise.all([listSongs(pool, { sort: 'featured' }), listSongs(pool, { sort: 'new' }), listSongs(pool, { sort: 'popular' }), listArtists(pool), listAlbums(pool)]).catch((error) => {
    console.error('[music] home:', error.message)
    return []
  })

  return (
    <MusicPage tools={<MusicSearch />}>
      <MusicHome featured={featured} fresh={fresh} popular={popular} artists={artists} albums={albums} />
    </MusicPage>
  )
}
