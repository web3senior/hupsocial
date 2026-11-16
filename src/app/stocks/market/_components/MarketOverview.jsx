'use client'

import { useRef } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { CaretLeftIcon, CaretRightIcon } from '@phosphor-icons/react'
import ChainTag from '@/components/stocks/ChainTag'
import StockLogo from '@/components/stocks/StockLogo'
import { STOCK_ISSUERS } from '@/config/stocks'
import { getChainIconUrl } from '@/lib/chains'
import styles from './MarketOverview.module.scss'

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const count = new Intl.NumberFormat(undefined)
const MOVERS_SHOWN = 12

const compactUsd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })

/** The middle value of a list of numbers, or null for an empty one. */
const median = (values) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

/**
 * The market in three groups: what's listed (with each chain's count), how the day is going (the
 * median move and a breadth bar of up, flat and down), and Hup's own trading (`hup`: every
 * verified trade made through Hup). A stock on several chains counts once in the total, and once
 * on each chain it trades on.
 */
export function MarketStats({ stocks, hup = null }) {
  const onIssuer = (key) => stocks.filter((stock) => stock.listings.some((listing) => listing.issuer === key)).length
  const moves = stocks.map((stock) => stock.change24h).filter(Number.isFinite)
  const up = moves.filter((move) => move > 0).length
  const down = moves.filter((move) => move < 0).length
  const flat = moves.length - up - down
  const typical = median(moves)
  const share = (value) => (moves.length ? `${(value / moves.length) * 100}%` : '0%')

  return (
    <section className={styles.stats} aria-labelledby="market-stats-title">
      <h2 id="market-stats-title" className={styles.title}>
        Market at a glance
      </h2>
      <dl className={styles.stats__grid}>
        <div className={styles.stats__group}>
          <dt className={styles.stats__label}>Stocks &amp; ETFs listed</dt>
          <dd className={styles.stats__value}>{count.format(stocks.length)}</dd>
          <dd className={styles.stats__detail}>
            <ul className={styles.stats__chains}>
              {Object.values(STOCK_ISSUERS).map((issuer) => {
                const icon = getChainIconUrl(issuer.chainId)
                const name = `${issuer.label} on ${issuer.chainName}`
                return (
                  <li key={issuer.key} className={styles.stats__chain} title={name}>
                    {icon && <img src={icon} alt="" />}
                    <span className={styles.stats__hidden}>{name}: </span>
                    {count.format(onIssuer(issuer.key))}
                  </li>
                )
              })}
            </ul>
          </dd>
        </div>

        <div className={styles.stats__group}>
          <dt className={styles.stats__label}>Median move today</dt>
          <dd
            className={clsx(
              styles.stats__value,
              typical > 0 && styles['stats__value--up'],
              typical < 0 && styles['stats__value--down']
            )}
          >
            {typical === null ? '—' : `${percent.format(typical)}%`}
          </dd>
          <dd className={styles.stats__detail}>
            <div className={styles.breadth} role="img" aria-label={`${up} up, ${flat} flat, ${down} down today`}>
              <span className={styles.breadth__up} style={{ width: share(up) }} />
              <span className={styles.breadth__flat} style={{ width: share(flat) }} />
              <span className={styles.breadth__down} style={{ width: share(down) }} />
            </div>
            <div className={styles.breadth__legend} aria-hidden="true">
              <span className={styles['breadth__count--up']}>▲ {count.format(up)} up</span>
              {flat > 0 && <span>{count.format(flat)} flat</span>}
              <span className={styles['breadth__count--down']}>▼ {count.format(down)} down</span>
            </div>
          </dd>
        </div>

        <div className={styles.stats__group}>
          <dt className={styles.stats__label}>Traded on Hup</dt>
          <dd className={styles.stats__value}>{hup ? compactUsd.format(hup.volumeUsd) : '—'}</dd>
          <dd className={styles.stats__detail}>
            {hup
              ? `${count.format(hup.trades)} trade${hup.trades === 1 ? '' : 's'} · ${count.format(hup.traders)} trader${hup.traders === 1 ? '' : 's'}`
              : 'No trades yet'}
          </dd>
        </div>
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
