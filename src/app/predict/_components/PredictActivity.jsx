'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import clsx from 'clsx'
import { formatUnits } from 'viem'
import Profile from '@/components/Profile'
import EmptyState from '@/components/ui/EmptyState'
import Shimmer from '@/components/ui/Shimmer'
import { Rise } from 'cube-motion/react'
import { ChartLineUpIcon, PulseIcon } from '@phosphor-icons/react'
import { coinInfo } from '@/config/updownCoins'
import CoinLogo from '../updown/_components/CoinLogo'
import { lengthLabel } from '../updown/_components/MarketsList'
import { shortMoney, useLyxUsd } from '../updown/_components/Amount'
import useMarketBets from '../updown/_components/useMarketBets'
import { ADDRESS, CHAIN_ID } from '../updown/_components/useUpDownMarkets'
import SectionHead from './SectionHead'
import styles from './PredictActivity.module.scss'

const ROWS = 30
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'narrow' })
const compact = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

const fetcher = async (url) => {
  const response = await fetch(url)
  const payload = await response.json()
  if (!response.ok || payload.success === false) throw new Error(payload.error || 'Could not load activity')
  return payload
}

/** "now", "2m ago", "3h ago", from unix ms. */
const agoOf = (at, now) => {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 45) return 'now'
  if (s < 3600) return relative.format(-Math.floor(s / 60), 'minute')
  if (s < 86_400) return relative.format(-Math.floor(s / 3600), 'hour')
  return relative.format(-Math.floor(s / 86_400), 'day')
}

/** Unix ms, ticking every 15 seconds so "2m ago" stays true. Null until mounted. */
function useNow() {
  const [now, setNow] = useState(null)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0)
    const id = setInterval(tick, 15_000)
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [])
  return now
}

// Test bets stand in for real ones while developing: on in `next dev` (add ?demo=off to hide
// them), compiled out of production builds, where NODE_ENV is always 'production'
const DEMO = process.env.NODE_ENV !== 'production'
const DEMO_LYX = [5, 10, 25, 50, 100, 250]
// The seed batch lands at once, spread over the last few minutes so it reads like a real feed
const DEMO_SEED_AGES_S = [8, 40, 95, 180, 300]

/**
 * Made-up Up or Down bets for development, from the people already in the feed, so the rows and
 * their motion can be seen before real bets exist: a seeded batch, then a new one every few
 * seconds. Returns nothing in production.
 */
function useDemoBets(markets, accounts) {
  const [enabled, setEnabled] = useState(false)
  const [bets, setBets] = useState([])
  // The latest lists, read by the timer without restarting it on every refetch
  const source = useRef({ markets, accounts })
  useEffect(() => {
    source.current = { markets, accounts }
  }, [markets, accounts])

  useEffect(() => {
    if (!DEMO) return undefined
    const id = setTimeout(() => setEnabled(new URLSearchParams(window.location.search).get('demo') !== 'off'), 0)
    return () => clearTimeout(id)
  }, [])

  const ready = enabled && markets.length > 0
  useEffect(() => {
    if (!ready) return undefined
    let n = 0
    const make = (ageS = 0) => {
      const { markets: list, accounts: people } = source.current
      const pool = people.length ? people : ['0x000000000000000000000000000000000000dEaD']
      n += 1
      return {
        key: `demo-${n}`,
        marketId: list[Math.floor(Math.random() * list.length)].id,
        account: pool[Math.floor(Math.random() * pool.length)],
        up: Math.random() < 0.55,
        amount: BigInt(DEMO_LYX[Math.floor(Math.random() * DEMO_LYX.length)]) * 10n ** 18n,
        at: Date.now() - ageS * 1000,
      }
    }
    const seed = setTimeout(() => setBets(DEMO_SEED_AGES_S.map((age) => make(age))), 0)
    const id = setInterval(() => setBets((current) => [make(), ...current].slice(0, 20)), 3_500)
    return () => {
      clearTimeout(seed)
      clearInterval(id)
    }
  }, [ready])

  return bets
}

/**
 * One bet, quote-row style: the market's logo; its name over who bet and when; the stake over
 * the side it went to.
 */
function ActivityCard({ row, now, index }) {
  const side = row.side === 'up' ? '↑ Up' : row.side === 'down' ? '↓ Down' : 'Bet'
  return (
    // Rises once, when it first appears: the first batch staggers in, a new bet lands on top. The
    // delay only matters at mount, so rows pushed down by newer ones never move again
    <Rise as="li" className={styles.card} delay={Math.min(index, 10) * 40}>
      <Link href={row.href} className={styles.card__logo} aria-hidden="true" tabIndex={-1}>
        {row.symbol ? <CoinLogo symbol={row.symbol} size={40} /> : <ChartLineUpIcon size={20} />}
      </Link>
      <div className={styles.card__main}>
        <Link href={row.href} className={styles.card__market}>
          {row.market}
        </Link>
        <div className={styles.card__who}>
          <Profile creator={row.account} networkId={row.networkId} variant="compact" size={16} fingerprint={false} minimal badgeSize="xs" className={styles.card__profile} />
          {now && <span className={styles.card__time}>· {agoOf(row.at, now)}</span>}
        </div>
      </div>
      <div className={styles.card__figures}>
        <span className={styles.card__amount}>{row.amount}</span>
        <span className={clsx(styles.card__side, styles[`card__side--${row.side || 'bet'}`])}>{side}</span>
      </div>
    </Rise>
  )
}

/**
 * Every bet across /predict as it happens, Up or Down and community markets together: Up or Down
 * bets read straight from HupUpDown's events (the last few hours, polled every few seconds) and
 * community market bets from the activity stream, merged newest first in one column.
 * @param {{ markets: Array<{ id: number, symbol: string, duration: number }>, className?: string }} props
 *   The Up or Down markets, to name each bet's market; className places the column.
 */
export default function PredictActivity({ markets, className }) {
  const lyxUsd = useLyxUsd()
  const now = useNow()
  const upDownBets = useMarketBets({ address: ADDRESS, chainId: CHAIN_ID, marketId: 'all' })
  const { data: community, error: communityError } = useSWR('/api/v1/activity?kinds=bet&limit=20', fetcher, { refreshInterval: 20_000 })
  const demoAccounts = useMemo(() => [...new Set((community?.data ?? []).map((item) => item.actor).filter(Boolean))], [community])
  const demoBets = useDemoBets(markets, demoAccounts)

  const rows = useMemo(() => {
    const byId = new Map(markets.map((market) => [market.id, market]))
    const fromUpDown = [...demoBets, ...upDownBets].map((bet) => {
      const market = byId.get(bet.marketId)
      return {
        key: `updown-${bet.key}`,
        account: bet.account,
        amount: shortMoney(bet.amount, lyxUsd),
        networkId: CHAIN_ID,
        side: bet.up ? 'up' : 'down',
        symbol: market?.symbol ?? null,
        market: market ? `${coinInfo(market.symbol).name} ${lengthLabel(market.duration)}` : 'Up or Down',
        href: `/predict/updown/${bet.marketId}`,
        at: bet.at,
      }
    })
    const fromCommunity = (community?.data ?? []).map((item) => ({
      key: item.uid,
      account: item.actor,
      networkId: item.network_id,
      amount: item.meta?.amount ? `${compact.format(Number(formatUnits(BigInt(item.meta.amount), item.meta.decimals ?? 18)))} ${item.meta.symbol || ''}`.trim() : 'a stake',
      side: null,
      symbol: null,
      market: item.meta?.title || 'a market',
      href: `/predict/${item.network_id}/${item.entity_id}`,
      at: item.ts * 1000,
    }))
    return [...fromUpDown, ...fromCommunity].sort((a, b) => b.at - a.at).slice(0, ROWS)
  }, [markets, upDownBets, demoBets, community, lyxUsd])
  // Shimmer until the community feed answers (or fails); Up or Down bets stream in after it
  const loading = !rows.length && community === undefined && !communityError

  return (
    <aside className={clsx(styles.activity, className)} aria-labelledby="predict-activity">
      <SectionHead id="predict-activity" icon={<PulseIcon />} title="Activity" />
      <div className={styles.activity__body}>
      {loading ? (
        <ul className={styles.activity__list} aria-label="Loading activity">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className={styles.skeleton}>
              <Shimmer className={styles.skeleton__logo} />
              <div className={styles.skeleton__lines}>
                <Shimmer className={clsx(styles.skeleton__line, styles['skeleton__line--name'])} />
                <Shimmer className={clsx(styles.skeleton__line, styles['skeleton__line--bet'])} />
              </div>
            </li>
          ))}
        </ul>
      ) : rows.length ? (
        <ul className={styles.activity__list}>
          {rows.map((row, index) => (
            <ActivityCard key={row.key} row={row} now={now} index={index} />
          ))}
        </ul>
      ) : (
        <EmptyState size="sm">No bets yet. The first one shows up here.</EmptyState>
      )}
      </div>
    </aside>
  )
}
