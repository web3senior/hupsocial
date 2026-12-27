import MusicGate from '../_components/MusicGate'
import MusicPage from '../_components/MusicPage'
import MusicMaker from './_components/MusicMaker'

export const metadata = {
  title: 'Add a song',
  description: 'Make a song with AI or upload one of your own, and publish it on Hup.',
  robots: { index: false },
}

/** ?artist=new makes another artist, ?artist=<id> starts a song with that one, ?edit=<id> changes it, and both
    together come back to the song. ?way=upload opens the page where a file is uploaded (MusicMaker). */
export default async function CreatePage({ searchParams }) {
  const { artist, edit } = await searchParams
  return (
    <MusicPage inside>
      <MusicGate>
        <MusicMaker artist={artist} edit={edit} />
      </MusicGate>
    </MusicPage>
  )
}
