import MusicPage from '../_components/MusicPage'
import LikedSongs from './_components/LikedSongs'

export const metadata = {
  title: 'Liked songs',
  description: 'The songs you like on Hup, all in one list.',
  robots: { index: false },
}

// Every music page reads whether songs may be made
export const dynamic = 'force-dynamic'

export default function LikedPage() {
  return (
    <MusicPage>
      <LikedSongs />
    </MusicPage>
  )
}
