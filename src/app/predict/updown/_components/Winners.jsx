'use client'

import { useMemo } from 'react'
import Link from 'next/link'
import clsx from 'clsx'

import { TrophyIcon } from '@phosphor-icons/react'
import { useProfile } from '@/hooks/useProfile'
import Avatar from '@/components/ui/Avatar'
import Amount from './Amount'
import styles from './Winners.module.scss'

// Matches HupUpDown.RoundStatus
const SETTLED = 2
const TOP_WINS = 5
const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })

/**
 * Who won what in the settled rounds the page knows about, biggest first. A wallet's stakes on the
 * winning side of a round add up to one win; its profit is its share of the pot after the fee, less
 * what it staked. Losses and refunds never appear: this is the green side only.
 * @param {Array<{ epoch: number, account: string, up: boolean, amount: bigint }>} bets From useMarketBets.
 * @param {Array<Object>} rounds RoundView structs from getRounds (the past strip's rounds).
 * @returns {Array<{ key: string, epoch: number, startsAt: number, account: string, up: boolean, stake: bigint, profit: bigint }>}
 */
export function useWins(bets, rounds) {
  return useMemo(() => {
    const byEpoch = new Map(rounds.map((round) => [Number(round.epoch), round]))
    const stakes = new Map()
    for (const bet of bets) {
      const round = byEpoch.get(bet.epoch)
      if (!round || Number(round.status) !== SETTLED) continue
      const upWon = round.closePrice >= round.openPrice
      if (bet.up !== upWon) continue
      const key = `${bet.epoch}-${bet.account.toLowerCase()}`
      const row = stakes.get(key) || { key, epoch: bet.epoch, startsAt: Number(round.startsAt), account: bet.account, up: upWon, stake: 0n, round }
      row.stake += bet.amount
      stakes.set(key, row)
    }
    return [...stakes.values()]
      .map(({ round, ...row }) => {
        const pot = round.upPool + round.downPool
        const distributable = pot - (pot * round.feeBps) / 10_000n
        const winPool = row.up ? round.upPool : round.downPool
        return { ...row, profit: (row.stake * distributable) / winPool - row.stake }
      })
      .filter((win) => win.profit > 0n)
      .sort((a, b) => (b.profit > a.profit ? 1 : b.profit < a.profit ? -1 : b.epoch - a.epoch))
  }, [bets, rounds])
}

function WinnerName({ account }) {
  const { profile } = useProfile(account)
  return profile?.username || profile?.name || `${account.slice(0, 6)}…${account.slice(-4)}`
}

/**
 * A thin green strip of recent wins, newest first, scrolling sideways. Reduced motion stops the
 * scroll and lets it wrap instead.
 */
export function WinnersTicker({ wins, symbol }) {
  const recent = useMemo(() => [...wins].sort((a, b) => b.epoch - a.epoch).slice(0, 12), [wins])
  if (!recent.length) return null

  const items = recent.map((win) => (
    <Link key={win.key} href={`/${win.account}`} className={styles.ticker__item}>
      <strong>
        <WinnerName account={win.account} />
      </strong>
      won <Amount wei={win.profit} sign="+" className={styles.ticker__amount} /> on {symbol} {win.up ? 'Up' : 'Down'} · {clock.format(win.startsAt * 1000)}
    </Link>
  ))

  return (
    <div className={styles.ticker} aria-label="Recent wins">
      <span className={styles.ticker__label}>
        <TrophyIcon size={14} weight="fill" aria-hidden="true" />
        Winners
      </span>
      {/* A few wins sit still; enough to fill the strip scroll, with the ends faded */}
      <div className={clsx(styles.ticker__viewport, recent.length >= 3 && styles['ticker__viewport--moving'])}>
        {/* Two copies back to back make the loop seamless; the second is hidden from readers */}
        <div className={clsx(styles.ticker__track, recent.length < 3 && styles['ticker__track--still'])}>
          <div className={styles.ticker__run}>{items}</div>
          {recent.length >= 3 && (
            <div className={styles.ticker__run} aria-hidden="true">
              {items}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function WinRow({ win, rank, symbol }) {
  const { profile } = useProfile(win.account)
  return (
    <li className={styles.top__row}>
      <span className={styles.top__rank}>{rank}</span>
      <Link href={`/${win.account}`} className={styles.top__who}>
        <Avatar src={profile?.profileImage} size={28} alt="" />
        <span className={styles.top__name}>{profile?.username || profile?.name || `${win.account.slice(0, 6)}…${win.account.slice(-4)}`}</span>
      </Link>
      <span className={styles.top__amount}>
        <Amount wei={win.profit} sign="+" stack />
        <small>
          {symbol} {win.up ? 'Up' : 'Down'} · {clock.format(win.startsAt * 1000)}
        </small>
      </span>
    </li>
  )
}

/** The biggest wins among the rounds in view, for the right column. */
export function BiggestWins({ wins, symbol }) {
  const top = wins.slice(0, TOP_WINS)
  return (
    <section className={styles.top} aria-label="Biggest wins">
      <h2 className={styles.top__title}>
        <TrophyIcon size={16} weight="fill" aria-hidden="true" />
        Biggest wins
        <span className={styles.top__window}>last 4 hours</span>
      </h2>
      {top.length ? (
        <ol className={styles.top__list}>
          {top.map((win, index) => (
            <WinRow key={win.key} win={win} rank={index + 1} symbol={symbol} />
          ))}
        </ol>
      ) : (
        <p className={styles.top__empty}>No winners yet. The next round could be yours.</p>
      )}
    </section>
  )
}
