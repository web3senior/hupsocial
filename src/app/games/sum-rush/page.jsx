import SumRush from './_components/SumRush'

/**
 * @file app/games/sum-rush/page.jsx
 * @description Sum Rush: a mini game of making target sums against the clock, with a leaderboard.
 */

export const metadata = {
  title: 'Sum Rush · Hup Games',
  description: 'Tap numbers that add up to the target before the clock runs out. Quick, simple, and harder than it looks. Climb the Hup leaderboard.',
  alternates: { canonical: '/games/sum-rush' },
}

export default function SumRushPage() {
  return <SumRush />
}
