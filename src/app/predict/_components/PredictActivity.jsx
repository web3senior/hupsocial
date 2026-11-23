'use client'

import { useEffect, useMemo, useState } from 'react'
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
  const { data: community, error: communityError } = useSWR(`/api/v1/activity?kinds=bet&limit=${ROWS}`, fetcher, { refreshInterval: 20_000 })

  const rows = useMemo(() => {
    const byId = new Map(markets.map((market) => [market.id, market]))
    const fromUpDown = upDownBets.map((bet) => {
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
    const stream = community?.data ?? []
    // The stream also carries Up or Down bets (entity_type 'updown_market', uid 'updown:<tx>-<log>').
    // The chain read above only covers the last few hours, so the stream supplies the older ones;
    // they share the chain rows' key, so a bet seen in both shows once
    const fromStreamUpDown = stream
      .filter((item) => item.entity_type === 'updown_market')
      .map((item) => {
        const market = byId.get(Number(item.entity_id))
        const meta = item.meta ?? {}
        return {
          key: `updown-${String(item.uid).replace(/^updown:/, '')}`,
          account: item.actor,
          amount: meta.amount ? shortMoney(BigInt(meta.amount), lyxUsd) : 'a stake',
          networkId: item.network_id ?? CHAIN_ID,
          side: meta.side === 'up' || meta.side === 'down' ? meta.side : null,
          symbol: market?.symbol ?? null,
          market: market ? `${coinInfo(market.symbol).name} ${lengthLabel(market.duration)}` : meta.title || 'Up or Down',
          href: `/predict/updown/${item.entity_id}`,
          at: item.ts * 1000,
        }
      })
    const fromCommunity = stream.filter((item) => item.entity_type !== 'updown_market').map((item) => ({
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
    // Chain rows first so they win the dedupe: their timestamps tick with the live feed
    const unique = new Map()
    for (const row of [...fromUpDown, ...fromStreamUpDown, ...fromCommunity]) if (!unique.has(row.key)) unique.set(row.key, row)
    return [...unique.values()].sort((a, b) => b.at - a.at).slice(0, ROWS)
  }, [markets, upDownBets, community, lyxUsd])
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
        <EmptyState size="sm" align="center" icon={PulseIcon} className={styles.activity__empty}>
          No bets yet. The first one shows up here.
        </EmptyState>
      )}
      </div>
    </aside>
  )
}
