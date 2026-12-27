import { redirect } from 'next/navigation'

// Points are ranked on the leaderboard; old links to a page of their own still land there
export default function PointsPage() {
  redirect('/leaderboard')
}
