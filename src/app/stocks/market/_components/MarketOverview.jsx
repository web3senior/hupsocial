'use client'

import { useRef } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'
import ChainTag from '@/components/stocks/ChainTag'
import StockLogo from '@/components/stocks/StockLogo'
import { STOCK_ISSUERS } from '@/config/stocks'
import styles from './MarketOverview.module.scss'

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const count = new Intl.NumberFormat(undefined)
const MOVERS_SHOWN = 12

const compactUsd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })

/**
 * The market in figures, on a hairline-divided row like the launchpad's: what's listed, how the
 * day is going, and Hup's own trading (`hup`: every verified trade made through Hup).
 */
export function MarketStats({ stocks, hup = null }) {
  const onIssuer = (key) => stocks.filter((stock) => stock.listings.some((listing) => listing.issuer === key)).length
  const up = stocks.filter((stock) => stock.change24h > 0).length
  const down = stocks.filter((stock) => stock.change24h < 0).length
  const items = [
    ['Stocks & ETFs', count.format(stocks.length)],
    ...Object.values(STOCK_ISSUERS).map((issuer) => [`On ${issuer.chainName}`, count.format(onIssuer(issuer.key))]),
    ['Up · down today', `${count.format(up)} · ${count.format(down)}`],
    [
      `Trades on Hup${hup?.traders ? ` · ${count.format(hup.traders)} trader${hup.traders === 1 ? '' : 's'}` : ''}`,
      hup ? count.format(hup.trades) : '—',
    ],
    ['Traded on Hup', hup ? compactUsd.format(hup.volumeUsd) : '—'],
  ]
  return (
    <section className={styles.stats} aria-labelledby="market-stats-title">
      <h2 id="market-stats-title" className={styles.title}>
        Market at a glance
      </h2>
      <dl className={styles.stats__grid} style={{ '--stat-count': items.length }}>
        {items.map(([label, value]) => (
          <div key={label} className={styles.stats__item}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Today's biggest moves, either way, as one row of cards that scrolls sideways. */
export function MoversRail({ stocks }) {
  const railRef = useRef(null)
  const movers = stocks
    .filter((stock) => Number.isFinite(stock.change24h) && stock.change24h !== 0)
    .sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h))
    .slice(0, MOVERS_SHOWN)
  if (!movers.length) return null

  const scrollByPage = (direction) =>
    railRef.current?.scrollBy({ left: direction * railRef.current.clientWidth * 0.85, behavior: 'smooth' })

  return (
    <section className={styles.movers} aria-labelledby="movers-title">
      <header className={styles.movers__head}>
        <h2 id="movers-title" className={styles.title}>
          Biggest movers today
        </h2>
        <span className={styles.movers__arrows}>
          <button type="button" className={styles.movers__arrow} aria-label="Scroll movers left" onClick={() => scrollByPage(-1)}>
            <CaretLeftIcon size={16} aria-hidden="true" />
          </button>
          <button type="button" className={styles.movers__arrow} aria-label="Scroll movers right" onClick={() => scrollByPage(1)}>
            <CaretRightIcon size={16} aria-hidden="true" />
          </button>
        </span>
      </header>
      <ul ref={railRef} className={styles.movers__rail}>
        {movers.map((stock) => (
          <li key={stock.ticker} className={styles.card}>
            <Link href={`/stocks/market/${encodeURIComponent(stock.ticker)}`} className={styles.card__link} title={stock.name}>
              <span className={styles.card__top}>
                <StockLogo src={stock.logo} ticker={stock.ticker} className={styles.card__logo} />
                <span className={styles.card__names}>
                  <strong>{stock.ticker}</strong>
                  <span>{stock.name}</span>
                </span>
              </span>
              <span className={styles.card__figures}>
                <strong>{stock.price ? usd.format(stock.price) : '—'}</strong>
                <span
                  className={clsx(styles.card__change, stock.change24h > 0 ? styles['card__change--up'] : styles['card__change--down'])}
                >
                  {percent.format(stock.change24h)}%
                </span>
              </span>
              <span className={styles.card__foot}>
                <span className={styles.card__issuer}>
                  {stock.listings
                    .map((listing) => STOCK_ISSUERS[listing.issuer]?.chainName)
                    .filter(Boolean)
                    .join(' & ')}
                </span>
                <span className={styles.card__where}>
                  {stock.listings.map((listing) => (
                    <ChainTag key={listing.issuer} issuer={listing.issuer} iconOnly />
                  ))}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
