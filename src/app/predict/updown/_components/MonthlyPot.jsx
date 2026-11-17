'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { useConnection } from 'wagmi'
import { ArrowSquareOutIcon, ClockIcon } from '@phosphor-icons/react'
import Profile from '@/components/Profile'
import { config } from '@/config/wagmi'
import { monthName } from '@/config/updownPot'
import Amount, { shortMoney, useLyxUsd } from './Amount'
import PotMoney from './PotMoney'
import styles from './MonthlyPot.module.scss'

const SHOWN = 5
const PLACES = ['1st', '2nd', '3rd']
const fetcher = (url) =>
  fetch(url, { cache: 'no-store' })
    .then((response) => response.json())
    .then((body) => (body?.success ? body.data : null))
const explorer = config.chains.find((chain) => chain.id === 42)?.blockExplorers?.default?.url?.replace(/\/$/, '')

/** "13d 05h 28m": time left until `end`. */
function timeLeft(end, now) {
  const minutes = Math.max(0, Math.floor((end - now) / 60_000))
  const pad = (value) => String(value).padStart(2, '0')
  return `${Math.floor(minutes / 1440)}d ${pad(Math.floor((minutes % 1440) / 60))}h ${pad(minutes % 60)}m`
}

/** Wall clock in ms, ticking each minute; null until mounted so the server and client render alike. */
function useMinuteClock() {
  const [now, setNow] = useState(null)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 60_000)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [])
  return now
}

/** A standings row: rank, trader with how close they are to placing, profit. */
function Row({ row, minRounds, mine }) {
  const profit = BigInt(row.profit)
  const short = minRounds - row.rounds
  return (
    <li className={clsx(styles.row, !row.rank && styles['row--out'], mine && styles['row--mine'])}>
      <span className={clsx(styles.row__rank, row.rank && row.rank <= 3 && styles[`row__rank--${row.rank}`])} aria-label={row.rank ? `Rank ${row.rank}` : 'Not placed yet'}>
        {row.rank ?? '–'}
      </span>
      <Profile creator={row.account} variant="fullWithoutTime" size={28} showAddress={false} tag={mine ? 'You' : null} className={styles.row__who} />
      {short > 0 ? (
        <span className={styles.row__meta} title={`Bet in ${minRounds} settled rounds this month to qualify for a prize`}>
          <span className={styles.row__bar} style={{ '--progress': row.rounds / minRounds }} aria-hidden="true" />
          {short} more {short === 1 ? 'round' : 'rounds'} to qualify
        </span>
      ) : (
        <span className={styles.row__meta}>
          {row.rounds} rounds · {row.wins} won{row.rank ? '' : ' · needs a profit to place'}
        </span>
      )}
      <Amount wei={profit < 0n ? -profit : profit} sign={profit < 0n ? '−' : '+'} stack className={clsx(styles.row__profit, profit < 0n && styles['row__profit--loss'])} />
    </li>
  )
}

/**
 * The monthly pot: a share of every settled round's pot, paid out to the month's most profitable
 * wallets. Coins drift across the whole card; on top sit the pool, the time left and the three prizes,
 * then the standings (the viewer's own place included) and last month's winners with their payouts.
 * @param {{ compact?: boolean }} props compact: boxed as a card, for the markets grid.
 */
export default function MonthlyPot({ compact = false }) {
  const { address } = useConnection()
  const lyxUsd = useLyxUsd()
  const now = useMinuteClock()
  const { data } = useSWR('/api/v1/updown/leaderboard', fetcher, { refreshInterval: 30_000 })
  // Last month's winners show wherever the card does, so a paid prize is always visible somewhere
  const { data: last } = useSWR('/api/v1/updown/leaderboard?month=previous', fetcher, { refreshInterval: 300_000 })

  if (!data) return null
  const { rules } = data
  const pot = BigInt(data.pot)
  const me = address?.toLowerCase()
  const shown = data.standings.slice(0, SHOWN)
  const mine = me && !shown.some((row) => row.account === me) ? data.standings.find((row) => row.account === me) : null
  const holders = new Map(data.standings.filter((row) => row.rank && row.rank <= rules.split.length).map((row) => [row.rank, row.account]))
  const lastWinners = (last?.standings || []).filter((row) => row.prize)
  const paid = new Map((last?.payouts || []).map((payout) => [payout.rank, payout]))

  return (
    <section className={clsx(styles.pot, compact && styles['pot--compact'])} aria-label="Monthly pot">
      {/* Coins and notes drifting across the whole card, behind everything in it */}
      <PotMoney />

      {/* --- Hero: the pool and the prizes --- */}
      <div className={styles.hero}>
        <div className={styles.hero__content}>
          <div className={styles.hero__top}>
            <h2 className={styles.hero__title}>
              {monthName(data.start)} pot
              <span className={styles.hero__live}>Live</span>
            </h2>
            {now && (
              <span className={styles.hero__clock} role="timer" aria-label="Time left this month">
                <ClockIcon size={14} weight="bold" aria-hidden="true" />
                {timeLeft(data.end, now)}
              </span>
            )}
          </div>

          <Amount wei={pot} stack className={styles.hero__amount} />
          <p className={styles.hero__rules}>
            {rules.potShareBps / 100}% of every round&apos;s pot · top {rules.split.length} by profit win · {rules.minRounds}+ rounds to qualify
          </p>

          <ol className={styles.prizes} aria-label="Prizes">
            {rules.split.map((share, index) => {
              const holder = holders.get(index + 1)
              return (
                <li key={share} className={clsx(styles.prize, styles[`prize--${index + 1}`])}>
                  <span className={styles.prize__place}>
                    {PLACES[index]} <small>{share}%</small>
                  </span>
                  <strong className={styles.prize__amount}>{shortMoney((pot * BigInt(share)) / 100n, lyxUsd)}</strong>
                  {holder ? <Profile creator={holder} variant="compact" size={18} className={styles.prize__holder} /> : <span className={clsx(styles.prize__holder, styles['prize__holder--open'])}>Open</span>}
                </li>
              )
            })}
          </ol>
        </div>
      </div>

      {/* --- Standings --- */}
      <div className={styles.board}>
        <h3 className={styles.board__title}>Leaderboard</h3>
        {shown.length ? (
          <ol className={styles.board__list}>
            {shown.map((row) => (
              <Row key={row.account} row={row} minRounds={rules.minRounds} mine={row.account === me} />
            ))}
          </ol>
        ) : (
          <p className={styles.board__empty}>No settled bets this month yet. Win a few rounds to take the lead.</p>
        )}
        {mine && (
          <>
            <span className={styles.board__gap}>Your place</span>
            <ol className={styles.board__list}>
              <Row row={mine} minRounds={rules.minRounds} mine />
            </ol>
          </>
        )}
      </div>

      {/* --- Last month's winners and their payouts --- */}
      {lastWinners.length > 0 && (
        <div className={styles.last}>
          <h3 className={styles.board__title}>{monthName(last.start)} winners</h3>
          <ol className={styles.last__list}>
            {lastWinners.map((row) => {
              const payout = paid.get(row.rank)
              return (
                <li key={row.account} className={styles.last__item}>
                  <span className={clsx(styles.row__rank, styles[`row__rank--${row.rank}`])}>{row.rank}</span>
                  <Profile creator={row.account} variant="fullWithoutTime" size={24} showAddress={false} tag={row.account === me ? 'You' : null} className={styles.row__who} />
                  <span className={styles.last__prize}>
                    <Amount wei={BigInt(row.prize)} />
                    {payout ? (
                      <a href={explorer ? `${explorer}/tx/${payout.txHash}` : undefined} target="_blank" rel="noreferrer" className={styles.last__paid}>
                        Paid <ArrowSquareOutIcon size={11} aria-hidden="true" />
                      </a>
                    ) : (
                      <small>Paying soon</small>
                    )}
                  </span>
                </li>
              )
            })}
          </ol>
        </div>
      )}
    </section>
  )
}
