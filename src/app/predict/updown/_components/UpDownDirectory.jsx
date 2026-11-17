'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { ClockIcon, SquaresFourIcon } from '@phosphor-icons/react'
import { coinInfo } from '@/config/updownCoins'
import EmptyState from '@/components/ui/EmptyState'
import { Spinner } from '@/components/Loading'
import CoinLogo from './CoinLogo'
import { lengthLabel } from './MarketsList'
import { shortMoney, useLyxUsd } from './Amount'
import useUpDownMarkets from './useUpDownMarkets'
import MonthlyPot from './MonthlyPot'
import styles from './UpDownDirectory.module.scss'

const lengthName = (seconds) => (seconds % 86400 === 0 ? 'Daily' : seconds % 3600 === 0 ? `${seconds / 3600} Hour` : `${seconds / 60} Min`)
// Semicircle of radius 40: its length, for the gauge's dash
const ARC = Math.PI * 40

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
 * Every Up or Down market as a grid of cards, like an exchange's crypto page: filter by round length
 * or by coin on the left, read how each next round leans from its gauge, and jump straight into a
 * side. Everything comes from the HupUpDown contract; adding a market in /admin adds its card.
 */
export default function UpDownDirectory() {
  const { markets, loading, deployed } = useUpDownMarkets()
  const lyxUsd = useLyxUsd()
  const [filter, setFilter] = useState({ kind: 'all', value: null })

  const lengths = useMemo(() => [...new Set(markets.map((market) => market.duration))].sort((a, b) => a - b), [markets])
  const coins = useMemo(() => [...new Set(markets.map((market) => market.symbol))], [markets])
  const shown = markets.filter((market) =>
    filter.kind === 'length' ? market.duration === filter.value : filter.kind === 'coin' ? market.symbol === filter.value : true
  )

  if (!deployed || (!loading && !markets.length)) {
    return <EmptyState align="center">Up or Down opens soon.</EmptyState>
  }
  if (loading) {
    return (
      <div className={styles.loading}>
        <Spinner size={28} />
      </div>
    )
  }

  const item = (key, label, icon, active, onClick, count) => (
    <li key={key}>
      <button type="button" className={clsx(styles.nav__item, active && styles['nav__item--active'])} aria-pressed={active} onClick={onClick}>
        {icon}
        <span>{label}</span>
        {count !== undefined && <span className={styles.nav__count}>{count}</span>}
      </button>
    </li>
  )

  return (
    <div className={styles.directory}>
      <nav className={styles.nav} aria-label="Filter markets">
        <ul className={styles.nav__list}>
          {item('all', 'All', <SquaresFourIcon size={18} />, filter.kind === 'all', () => setFilter({ kind: 'all', value: null }), markets.length)}
          {lengths.map((seconds) =>
            item(`len-${seconds}`, lengthName(seconds), <ClockIcon size={18} />, filter.kind === 'length' && filter.value === seconds, () => setFilter({ kind: 'length', value: seconds }))
          )}
        </ul>
        <ul className={clsx(styles.nav__list, styles['nav__list--coins'])}>
          {coins.map((symbol) =>
            item(`coin-${symbol}`, coinInfo(symbol).name, <CoinLogo symbol={symbol} size={20} />, filter.kind === 'coin' && filter.value === symbol, () => setFilter({ kind: 'coin', value: symbol }))
          )}
        </ul>
      </nav>

      <section className={styles.main} aria-label="Up or Down markets">
        <header className={styles.main__head}>
          <h1 className={styles.main__title}>Up or Down</h1>
          <p className={styles.main__subtitle}>Call the next round on top coins, staked in LYX. Rounds start every few minutes.</p>
        </header>
        <MonthlyPot compact />
        <div className={styles.grid}>
          {shown.map((market) => (
            <MarketCard key={market.id} market={market} lyxUsd={lyxUsd} />
          ))}
        </div>
      </section>
    </div>
  )
}
