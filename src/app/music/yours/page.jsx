import MusicGate from '../_components/MusicGate'
import MusicPage from '../_components/MusicPage'
import YourMusic from './_components/YourMusic'

export const metadata = {
  title: 'Your music',
  description: 'Your artists, albums and songs on Hup.',
  robots: { index: false },
}

/** ?song=<id> is the song a notification or the maker sent somebody here for. */
export default async function YoursPage({ searchParams }) {
  const { song } = await searchParams
  return (
    <MusicPage>
      <MusicGate>
        <YourMusic wanted={Number(song) || null} />
      </MusicGate>
    </MusicPage>
  )
}
