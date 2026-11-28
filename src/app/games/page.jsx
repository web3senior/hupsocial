import GamesHub from './_components/GamesHub'

/**
 * @file app/games/page.jsx
 * @description Every game on Hup in one place: Hup Clash and the mini games.
 */

export const metadata = {
  title: 'Games',
  description: 'Games on Hup: fight AI agents in Hup Clash, or play quick mini games and climb their leaderboards.',
  alternates: { canonical: '/games' },
}

export default function GamesPage() {
  return <GamesHub />
}
