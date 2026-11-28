import OddOne from './_components/OddOne'

/**
 * @file app/games/odd-one/page.jsx
 * @description Odd One: a mini game of spotting the tile with a different shade, with a leaderboard.
 */

export const metadata = {
  title: 'Odd One · Hup Games',
  description: 'Spot the one tile with a different shade. The grid grows and the difference shrinks every round. Climb the Hup leaderboard.',
  alternates: { canonical: '/games/odd-one' },
}

export default function OddOnePage() {
  return <OddOne />
}
