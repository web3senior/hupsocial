'use client'

import Link from 'next/link'
import { Rise } from 'cube-motion/react'
import { ArrowDownIcon, PlusIcon } from '@phosphor-icons/react'
import StockLogo from '@/components/stocks/StockLogo'
import { STOCK_ISSUERS } from '@/config/stocks'
import { getChainIconUrl } from '@/lib/chains'
import styles from './MarketHero.module.scss'

// The companies most people know, shown as coins when the market lists them with a logo
const FEATURED = ['NVDA', 'AAPL', 'TSLA', 'MSFT', 'GOOGL', 'AMZN', 'META']
const COINS_SHOWN = 6
const MIN_TRADE_USD = 2
const LIST = new Intl.ListFormat('en', { type: 'conjunction' })

/**
 * The top of /stocks: a row of company coins drawn from the live list, the claim, where it runs and
 * what it's paid in, and the two ways in (browse the list below, or have the agent build a basket).
 * Only what Hup actually offers is named: the issuers' chains and stablecoins, from config/stocks.
 */
export default function MarketHero({ stocks, onBrowse }) {
  const byTicker = new Map(stocks.map((stock) => [stock.ticker, stock]))
  const coins = FEATURED.map((ticker) => byTicker.get(ticker))
    .filter((stock) => stock?.logo)
    .slice(0, COINS_SHOWN)
  const issuers = Object.values(STOCK_ISSUERS)
  const issuerNames = LIST.format(issuers.map((issuer) => issuer.label))

  return (
    <section className={styles.hero} aria-labelledby="stocks-hero-title">
      {coins.length > 0 && (
        <Rise as="ul" targets="children" stagger={60} className={styles.hero__coins} aria-label="Popular stocks">
          {coins.map((stock, index) => (
            <li key={stock.ticker} className={styles.coin} style={{ '--coin-index': index, '--coin-count': coins.length }}>
              <Link
                href={`/stocks/market/${encodeURIComponent(stock.ticker)}`}
                className={styles.coin__face}
                title={`${stock.name} ($${stock.ticker})`}
              >
                <StockLogo src={stock.logo} ticker={stock.ticker} className={styles.coin__logo} lazy={false} />
                <span className={styles.coin__ticker}>{stock.ticker}</span>
              </Link>
            </li>
          ))}
        </Rise>
      )}

      <div className={styles.hero__text}>
        <h1 id="stocks-hero-title" className={styles.hero__title}>
          Real stocks. <span>Onchain.</span>
        </h1>
        <p className={styles.hero__lead}>
          {stocks.length} company stocks and ETFs as tokens, issued by {issuerNames}. Buy one, or let Hup’s agent build you a basket.
        </p>
      </div>

      <ul className={styles.hero__facts} aria-label="How it works">
        <li className={styles.fact}>
          <span className={styles.fact__icons} aria-hidden="true">
            {issuers.map((issuer) => {
              const icon = getChainIconUrl(issuer.chainId)
              return icon ? <img key={issuer.key} src={icon} alt="" /> : null
            })}
          </span>
          {issuers.map((issuer) => issuer.chainName).join(' · ')}
        </li>
        <li className={styles.fact}>Pay in {issuers.map((issuer) => issuer.cash.symbol).join(' · ')}</li>
        <li className={styles.fact}>Trade 24/7</li>
        <li className={styles.fact}>From ${MIN_TRADE_USD}</li>
      </ul>

      <div className={styles.hero__actions}>
        <button type="button" className={styles.hero__primary} onClick={onBrowse}>
          <ArrowDownIcon size={16} weight="bold" aria-hidden="true" /> Browse stocks
        </button>
        {/* The basket popup lives with the baskets below; the query string asks it to open */}
        <Link href="/stocks?build=1" scroll={false} className={styles.hero__secondary}>
          <PlusIcon size={16} weight="bold" aria-hidden="true" /> Build a basket
        </Link>
      </div>
    </section>
  )
}
