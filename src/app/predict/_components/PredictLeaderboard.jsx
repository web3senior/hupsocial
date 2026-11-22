'use client'

import { useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { TrophyIcon } from '@phosphor-icons/react'
import Profile from '@/components/Profile'
import EmptyState from '@/components/ui/EmptyState'
import Shimmer from '@/components/ui/Shimmer'
import { shortMoney, useLyxUsd } from '../updown/_components/Amount'
import SectionHead from './SectionHead'
import styles from './PredictLeaderboard.module.scss'

// The column shows the top five in full; no scroller inside a scroller
const TOP = 5
const PERIODS = [
  { value: '1d', label: '1D' },
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
  { value: 'all', label: 'All' },
]
// A test board stands in for an empty one while developing (add ?demo=off to hide it); production
// builds never show it, since NODE_ENV is always 'production' there
const DEMO = process.env.NODE_ENV !== 'production'

const fetcher = async (url) => {
  const response = await fetch(url)
  const payload = await response.json()
  if (!response.ok || payload.success === false) throw new Error(payload.error || 'Could not load the leaderboard')
  return payload.data ?? payload
}

/** A made-up board from people already on Hup, so the column can be seen before real winners. */
const demoStandings = (accounts, period) => {
  const scale = { '1d': 1, '7d': 4, '30d': 12, all: 20 }[period]
  return accounts.slice(0, TOP).map((account, index) => {
    const rounds = Math.max(3, Math.round((14 - index) * scale * 0.6))
    return {
      rank: index + 1,
      account,
      profit: (BigInt(Math.round((2600 / (index + 1.4)) * scale)) * 10n ** 18n).toString(),
      rounds,
      wins: Math.round(rounds * (0.72 - index * 0.03)),
    }
  })
}

/**
 * The wallets that made the most from Up or Down over a period, from the chain
 * (/api/v1/updown/leaderboard): rank, face and name, profit, and how many rounds it took.
 */
export default function PredictLeaderboard({ className }) {
  const lyxUsd = useLyxUsd()
  const [period, setPeriod] = useState('7d')
  const { data, error, isLoading } = useSWR(`/api/v1/updown/leaderboard?period=${period}&limit=${TOP}`, fetcher, { refreshInterval: 60_000, keepPreviousData: true })
  // Same key as the activity column, so this is a cache hit, not a second request
  const { data: activity } = useSWR(DEMO ? '/api/v1/activity?kinds=bet&limit=20' : null, (url) => fetch(url).then((r) => r.json()))
  const [demoOff] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('demo') === 'off')

  const real = data?.standings ?? []
  const accounts = [...new Set((activity?.data ?? []).map((item) => item.actor).filter(Boolean))]
  const demo = DEMO && !demoOff && !isLoading && !real.length && accounts.length > 0
  const standings = demo ? demoStandings(accounts, period) : real

  return (
    <section className={clsx(styles.board, className)} aria-labelledby="predict-leaderboard">
      <SectionHead id="predict-leaderboard" icon={<TrophyIcon />} title="Leaderboard">
        <div className={styles.board__periods} role="group" aria-label="Period">
          {PERIODS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={clsx(styles.board__period, period === option.value && styles['board__period--active'])}
              aria-pressed={period === option.value}
              onClick={() => setPeriod(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
      </SectionHead>

      {isLoading && !data ? (
        <ol className={styles.board__list} aria-label="Loading the leaderboard">
          {Array.from({ length: TOP }, (_, i) => (
            <li key={i} className={styles.skeleton}>
              <Shimmer className={styles.skeleton__face} />
              <Shimmer className={styles.skeleton__line} />
            </li>
          ))}
        </ol>
      ) : standings.length ? (
        <ol className={styles.board__list}>
          {standings.map((row, index) => (
            // Keyed by period too, so switching periods replays the stagger
            <Rise as="li" key={`${period}-${row.account}`} className={styles.row} delay={Math.min(index, 10) * 40}>
              <span className={clsx(styles.row__rank, row.rank <= 3 && styles['row__rank--top'])}>{row.rank}</span>
              <Profile creator={row.account} networkId={42} variant="compact" size={32} fingerprint={false} minimal className={styles.row__profile} />
              <span className={styles.row__figures}>
                <span className={styles.row__profit}>+{shortMoney(BigInt(row.profit), lyxUsd)}</span>
                <span className={styles.row__meta} title={`${row.wins} of ${row.rounds} rounds won`}>
                  {Math.round((row.wins / row.rounds) * 100)}% won
                </span>
              </span>
            </Rise>
          ))}
        </ol>
      ) : (
        <EmptyState size="sm">{error ? 'Could not load the leaderboard.' : 'No winners in this period yet.'}</EmptyState>
      )}
    </section>
  )
}
