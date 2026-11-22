'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import {
  CalendarDotIcon,
  CaretUpIcon,
  ChartBarIcon,
  ChartLineIcon,
  ClockCountdownIcon,
  ClockIcon,
  CoinsIcon,
  HandCoinsIcon,
  HourglassIcon,
  PlusIcon,
  SquaresFourIcon,
  TimerIcon,
  XIcon,
  TrendUpIcon,
  UsersThreeIcon,
} from '@phosphor-icons/react'
import { coinInfo } from '@/config/updownCoins'
import EmptyState from '@/components/ui/EmptyState'
import CreateMarketDialog from '@/components/CreateMarketDialog'
import { Spinner } from '@/components/Loading'
import CoinLogo from '../updown/_components/CoinLogo'
import { lengthLabel } from '../updown/_components/MarketsList'
import { moneyText, shortMoney, useLyxUsd } from '../updown/_components/Amount'
import useUpDownMarkets from '../updown/_components/useUpDownMarkets'
import ClaimsSection from '../updown/_components/ClaimsSection'
import useClaims from '../updown/_components/useClaims'
import PredictDirectory from './PredictDirectory'
import PredictActivity from './PredictActivity'
import PredictLeaderboard from './PredictLeaderboard'
import SectionHead, { HeadAction } from './SectionHead'
import styles from './PredictHub.module.scss'

// Every round length the nav always lists, each with its own icon; a market on any other length is added beside them
const DURATIONS = [
  { seconds: 300, name: '5 Min', Icon: TimerIcon },
  { seconds: 900, name: '15 Min', Icon: ClockCountdownIcon },
  { seconds: 3600, name: 'Hourly', Icon: ClockIcon },
  { seconds: 86_400, name: 'Daily', Icon: CalendarDotIcon },
  { seconds: 604_800, name: 'Weekly', Icon: ChartBarIcon },
  { seconds: 2_592_000, name: 'Monthly', Icon: ChartLineIcon },
]
const lengthName = (seconds) =>
  seconds % 86_400 === 0 ? `${seconds / 86_400} Day` : seconds % 3600 === 0 ? `${seconds / 3600} Hour` : `${seconds / 60} Min`
// Semicircle of radius 40: its length, for the gauge's dash
const ARC = Math.PI * 40
const ALL = { kind: 'all', value: null }

/** How the next round leans: a half-circle filled to the share of the pot on Up. */
function Gauge({ share }) {
  const tone = share === null ? 'idle' : share >= 50 ? 'up' : 'down'
  return (
    <span className={clsx(styles.gauge, styles[`gauge--${tone}`])} aria-label={share === null ? 'No bets yet' : `${share}% of the pot on Up`}>
      <svg viewBox="0 0 100 56" aria-hidden="true">
        <path className={styles.gauge__track} d="M10 50 A40 40 0 0 1 90 50" />
        {share !== null && <path className={styles.gauge__fill} d="M10 50 A40 40 0 0 1 90 50" strokeDasharray={`${(ARC * share) / 100} ${ARC}`} />}
      </svg>
      <span className={styles.gauge__value}>{share === null ? '—' : `${share}%`}</span>
      <span className={styles.gauge__label}>Up</span>
    </span>
  )
}

function MarketCard({ market, lyxUsd }) {
  const coin = coinInfo(market.symbol)
  const href = `/predict/updown/${market.id}`
  const pot = market.next ? market.next.upPool + market.next.downPool : 0n
  const share = pot > 0n ? Math.round((Number(market.next.upPool) / Number(pot)) * 100) : null

  return (
    <article className={styles.card}>
      <Link href={href} className={styles.card__head}>
        <CoinLogo symbol={market.symbol} size={44} />
        <span className={styles.card__title}>
          {coin.name} Up or Down {lengthLabel(market.duration)}
        </span>
        <Gauge share={share} />
      </Link>
      {/* Each side opens the market with that side already picked */}
      <div className={styles.card__sides}>
        <Link href={`${href}?side=up`} className={clsx(styles.card__side, styles['card__side--up'])}>
          Up
        </Link>
        <Link href={`${href}?side=down`} className={clsx(styles.card__side, styles['card__side--down'])}>
          Down
        </Link>
      </div>
      <footer className={styles.card__foot}>
        <span className={styles.card__live}>Live</span>
        <span>{shortMoney(market.volume, lyxUsd)} Vol.</span>
        <span aria-hidden="true">·</span>
        <span>{coin.name}</span>
      </footer>
    </article>
  )
}

/**
 * /predict: every prediction market in one place. Up or Down (HupUpDown rounds on top coins, in
 * LYX) comes first as live cards, and the markets people create follow underneath. The rail on
 * the left starts a market and filters by round length, by type or by coin; picking a length or a
 * coin narrows to Up or Down, since only those markets have one.
 */
export default function PredictHub() {
  const { markets, loading, deployed } = useUpDownMarkets()
  const lyxUsd = useLyxUsd()
  const claims = useClaims()
  const directoryRef = useRef(null)
  const dialogRef = useRef(null)
  const [filter, setFilter] = useState(ALL)
  const [open, setOpen] = useState({ duration: true, type: true, ticker: true })

  // The fixed lengths plus any odd one a market runs on, shortest first, each with its market count
  const lengths = useMemo(() => {
    const counts = new Map()
    for (const market of markets) counts.set(market.duration, (counts.get(market.duration) || 0) + 1)
    const known = new Set(DURATIONS.map((entry) => entry.seconds))
    const extra = [...counts.keys()].filter((seconds) => !known.has(seconds)).map((seconds) => ({ seconds, name: lengthName(seconds), Icon: ClockIcon }))
    return [...DURATIONS, ...extra].sort((a, b) => a.seconds - b.seconds).map((entry) => ({ ...entry, count: counts.get(entry.seconds) || 0 }))
  }, [markets])
  // Busiest coins first: by LYX staked across their markets, then by how many markets they run
  const coins = useMemo(() => {
    const totals = new Map()
    for (const market of markets) {
      const row = totals.get(market.symbol) || { symbol: market.symbol, count: 0, volume: 0n }
      row.count += 1
      row.volume += market.volume
      totals.set(market.symbol, row)
    }
    return [...totals.values()].sort((a, b) => (b.volume !== a.volume ? (b.volume > a.volume ? 1 : -1) : b.count - a.count))
  }, [markets])

  const is = (kind, value = null) => filter.kind === kind && filter.value === value
  const showUpDown = deployed && !is('type', 'community')
  const showCommunity = filter.kind === 'all' || is('type', 'community')
  // Highest volume first; ties keep the order markets were added in
  const shown = markets
    .filter((market) => (filter.kind === 'length' ? market.duration === filter.value : filter.kind === 'coin' ? market.symbol === filter.value : true))
    .sort((a, b) => (b.volume !== a.volume ? (b.volume > a.volume ? 1 : -1) : a.id - b.id))
  // What the active filter is called, for the bar that offers to clear it
  const filterLabel =
    filter.kind === 'length'
      ? lengths.find((entry) => entry.seconds === filter.value)?.name
      : filter.kind === 'coin'
        ? `${coinInfo(filter.value).name} (${filter.value})`
        : filter.kind === 'type'
          ? filter.value === 'updown'
            ? 'Up or Down'
            : 'Community markets'
          : null
  const emptyLength = filter.kind === 'length' ? lengths.find((entry) => entry.seconds === filter.value) : null

  const item = ({ key, label, icon, active, onClick, count, empty = false }) => (
    <li key={key}>
      <button
        type="button"
        className={clsx(styles.nav__item, active && styles['nav__item--active'], empty && styles['nav__item--empty'])}
        aria-pressed={active}
        onClick={onClick}
      >
        {icon && <span className={styles.nav__icon}>{icon}</span>}
        <span>{label}</span>
        {count !== undefined && <span className={styles.nav__count}>{count}</span>}
      </button>
    </li>
  )

  // A titled, foldable group of filters, with a Clear under its rows while one of them is the
  // filter in use; folding only applies on wide screens, phones get a scrolling row
  const group = (key, title, icon, children, owns) => (
    <div className={styles.nav__group}>
      <div className={styles.nav__groupHead}>
        <button
          type="button"
          className={styles.nav__groupToggle}
          aria-expanded={open[key]}
          aria-controls={`predict-nav-${key}`}
          onClick={() => setOpen((current) => ({ ...current, [key]: !current[key] }))}
        >
          <span className={styles.nav__icon}>{icon}</span>
          <span>{title}</span>
          <CaretUpIcon size={12} weight="bold" className={clsx(styles.nav__caret, !open[key] && styles['nav__caret--closed'])} aria-hidden="true" />
        </button>
      </div>
      <ul id={`predict-nav-${key}`} className={clsx(styles.nav__list, !open[key] && styles['nav__list--closed'])}>
        {children}
      </ul>
      {filter.kind === owns && (
        <button type="button" className={styles.nav__groupClear} onClick={() => setFilter(ALL)}>
          <XIcon size={12} weight="bold" aria-hidden="true" />
          Clear filter
        </button>
      )}
    </div>
  )

  // Picking the filter already in use clears it, so every row toggles
  const pick = (kind, value) => () => setFilter((current) => (current.kind === kind && current.value === value ? ALL : { kind, value }))

  return (
    <div className={styles.hub}>
      <nav className={styles.nav} aria-label="Filter markets">
        <button type="button" className={styles.nav__create} onClick={() => dialogRef.current?.open()}>
          <PlusIcon size={16} weight="bold" />
          Create
        </button>

        <ul className={styles.nav__list}>
          {item({ key: 'all', label: 'All', icon: <SquaresFourIcon size={18} />, active: filter.kind === 'all', onClick: () => setFilter(ALL) })}
        </ul>

        {claims.total > 0n && (
          <a href="#predict-claims" className={styles.nav__claims}>
            <HandCoinsIcon size={18} weight="fill" />
            <span>Claim</span>
            <span className={styles.nav__claimsAmount}>{moneyText(claims.total, lyxUsd)}</span>
          </a>
        )}

        {deployed &&
          group(
            'duration',
            'Duration',
            <HourglassIcon size={18} />,
            lengths.map(({ seconds, name, Icon, count }) =>
              item({ key: `len-${seconds}`, label: name, icon: <Icon size={18} />, active: is('length', seconds), onClick: pick('length', seconds), count, empty: count === 0 })
            ),
            'length'
          )}

        {group('type', 'Type', <SquaresFourIcon size={18} />, [
          deployed && item({ key: 'type-updown', label: 'Up or Down', icon: <TrendUpIcon size={18} />, active: is('type', 'updown'), onClick: pick('type', 'updown'), count: markets.length }),
          item({ key: 'type-community', label: 'Community', icon: <UsersThreeIcon size={18} />, active: is('type', 'community'), onClick: pick('type', 'community') }),
        ], 'type')}

        {coins.length > 0 &&
          group(
            'ticker',
            'Ticker',
            <CoinsIcon size={18} />,
            coins.map(({ symbol, count }) =>
              item({ key: `coin-${symbol}`, label: symbol, icon: <CoinLogo symbol={symbol} size={20} />, active: is('coin', symbol), onClick: pick('coin', symbol), count })
            ),
            'coin'
          )}
      </nav>

      <div className={styles.main}>
        {filterLabel && (
          <div className={styles.filterBar} role="status">
            <span>
              Showing <strong>{filterLabel}</strong>
              {filter.kind !== 'type' || filter.value === 'updown' ? ` · ${shown.length} market${shown.length === 1 ? '' : 's'}` : ''}
            </span>
            <button type="button" className={styles.filterBar__clear} onClick={() => setFilter(ALL)}>
              <XIcon size={12} weight="bold" aria-hidden="true" />
              Clear filter
            </button>
          </div>
        )}

        <ClaimsSection claims={claims} />

        {showUpDown && (
          <section className={styles.panel} aria-labelledby="predict-updown">
            <SectionHead id="predict-updown" icon={<TrendUpIcon />} title="Up or Down">
              {!loading && (
                <span className={styles.panel__meta}>
                  <span className={styles.panel__live} aria-hidden="true" />
                  {shown.length} market{shown.length === 1 ? '' : 's'}
                </span>
              )}
            </SectionHead>
            <div className={styles.panel__body}>
            {loading ? (
              <div className={styles.loading}>
                <Spinner size={28} />
              </div>
            ) : shown.length ? (
              <div className={styles.grid}>
                {shown.map((market) => (
                  <MarketCard key={market.id} market={market} lyxUsd={lyxUsd} />
                ))}
              </div>
            ) : (
              <EmptyState align="center">
                {!markets.length ? 'New Up or Down markets open soon.' : emptyLength ? `No ${emptyLength.name.toLowerCase()} markets yet.` : 'No markets here yet.'}
              </EmptyState>
            )}
            </div>
          </section>
        )}

        {/* Kept mounted while filtered out, so its list, scope and search survive a filter change */}
        <section className={styles.panel} aria-labelledby="predict-community" hidden={!showCommunity}>
          <SectionHead id="predict-community" icon={<UsersThreeIcon />} title="Community markets">
            <HeadAction label="Create a market" onClick={() => dialogRef.current?.open()}>
              <PlusIcon />
            </HeadAction>
          </SectionHead>
          <div className={styles.panel__body}>
            <PredictDirectory ref={directoryRef} />
          </div>
        </section>
      </div>

      {/* The right column: who is winning, then what is happening */}
      <div className={styles.hub__side}>
        <PredictLeaderboard />
        <PredictActivity markets={markets} />
      </div>

      <CreateMarketDialog ref={dialogRef} onCreated={() => directoryRef.current?.refresh()} />
    </div>
  )
}
