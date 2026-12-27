'use client'

import useSWR from 'swr'
import MyStanding, { MyStandingSkeleton } from './MyStanding'
import PlatformStats from './PlatformStats'
import Standings, { StandingsPlaceholder } from './Standings'
import { fetchStandings } from './ranking'
import styles from './Leaderboard.module.scss'

// The platform's all-time numbers; one row is enough, since only the totals are read
const PLATFORM_URL = `/api/v1/leaderboard?${new URLSearchParams({ period: 'all', limit: '1' })}`

/** Hup's own numbers, the reader's place, then everyone's. */
export default function Leaderboard() {
  const { data } = useSWR(PLATFORM_URL, fetchStandings)
  const networks = data?.meta?.networks ?? []

  return (
    <div className={styles.leaderboard}>
      <PlatformStats stats={data?.meta?.stats} dayStats={data?.meta?.stats_24h} networks={networks} />
      <MyStanding />
      <Standings networks={networks} />
    </div>
  )
}

/** The page's own shape while it loads. */
export function LeaderboardSkeleton() {
  return (
    <div className={styles.leaderboard} aria-busy="true">
      <PlatformStats />
      <MyStandingSkeleton />
      <StandingsPlaceholder />
    </div>
  )
}
