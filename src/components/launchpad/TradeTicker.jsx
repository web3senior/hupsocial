'use client'

import Link from 'next/link'
import { useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { formatUnits, zeroAddress } from 'viem'
import { fetchData } from '@/hooks/launchpad/useLaunches'
import { usePairPrices } from '@/hooks/launchpad/useMarkets'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { formatCount, formatEth, formatUsd } from '@/lib/launchpad/format'
import { LaunchArt } from './LaunchCard'
import CoinProfile from './CoinProfile'
import styles from './TradeTicker.module.scss'

const changeFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 1, signDisplay: 'exceptZero' })

/** Recent swaps across all launchpad coins, shared by every token trading page. */
export default function TradeTicker() {
  const [view, setView] = useState('trending')
  const trending = view === 'trending'
  const { data: trades, error } = useSWR(trending ? '/api/v1/launchpad/trending?limit=12' : '/api/v1/launchpad/trades?limit=20', fetchData, {
    refreshInterval: 15_000,
    dedupingInterval: 5_000,
  })
  const { data: prices } = usePairPrices()
  const ethUsd = prices?.[zeroAddress]
  const money = (wei) => ethUsd > 0 ? formatUsd(Number(formatUnits(BigInt(wei), 18)) * ethUsd) : formatEth(wei)

  return (
    <section className={styles.ticker} aria-label="Discover launchpad coins">
      <div className={styles.ticker__tabs} role="group" aria-label="Coin activity view">
        <button type="button" aria-pressed={trending} onClick={() => setView('trending')} title="Ranked by 1h volume and unique traders">Trending</button>
        <button type="button" aria-pressed={!trending} onClick={() => setView('trades')}>Recent trades</button>
      </div>
      <nav className={styles.ticker__scroll} aria-label={trending ? 'Trending coins in the last hour' : 'Recent trades across all coins'} tabIndex={0}>
        {!trades?.length ? (
          <p className={styles.ticker__empty}>{error ? 'Activity is temporarily unavailable.' : !trades ? 'Loading activity…' : trending ? 'No trades in the last hour.' : 'No trades yet.'}</p>
        ) : (
          <ul className={styles.ticker__list}>
            {trades.map((trade) => {
              if (trending) {
                const chain = LAUNCH_CHAINS[trade.chainKey]?.shortName || trade.chainKey
                return (
                  <li key={trade.token} className={styles.ticker__item}>
                    <Link href={`/launchpad/${trade.token}`} className={styles.ticker__coin} title={trade.name}>
                      <LaunchArt launch={trade} className={styles.ticker__art} />
                      <span>${trade.symbol}</span>
                    </Link>
                    <span
                      className={clsx(styles.ticker__amount, trade.change != null && (trade.change >= 0 ? styles['ticker__amount--buy'] : styles['ticker__amount--sell']))}
                      title={`1h price change on ${chain}; volume and traders span all chains`}
                    >
                      {trade.change == null ? '—' : `${changeFormat.format(trade.change)}%`}
                    </span>
                    <span className={styles.ticker__stat} title="Trading volume in the last hour, all chains">{money(trade.volumeWei)} vol</span>
                    <span className={styles.ticker__stat} title="Unique trader wallets in the last hour, all chains">{formatCount(trade.traders)} {trade.traders === 1 ? 'trader' : 'traders'}</span>
                  </li>
                )
              }
              const buy = trade.side === 'buy'
              const amount = ethUsd > 0 ? formatUsd(Number(formatUnits(BigInt(trade.ethWei), 18)) * ethUsd) : formatEth(trade.ethWei)
              const chain = LAUNCH_CHAINS[trade.chainKey]?.shortName || trade.chainKey
              return (
                <li key={`${trade.chainId}:${trade.txHash}:${trade.logIndex}`} className={styles.ticker__item}>
                  <Link href={`/launchpad/${trade.token}`} className={styles.ticker__coin} title={trade.name}>
                    <LaunchArt launch={trade} className={styles.ticker__art} />
                    <span>${trade.symbol}</span>
                  </Link>
                  <CoinProfile address={trade.trader} size={20} className={styles.ticker__trader} />
                  <Link
                    href={`/launchpad/${trade.token}`}
                    className={clsx(styles.ticker__amount, buy ? styles['ticker__amount--buy'] : styles['ticker__amount--sell'])}
                    aria-label={`${buy ? 'Buy' : 'Sell'} ${trade.symbol} for ${amount} on ${chain}`}
                    title={`${buy ? 'Buy' : 'Sell'} on ${chain}`}
                  >
                    {buy ? '+' : '−'}{amount}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </nav>
    </section>
  )
}
