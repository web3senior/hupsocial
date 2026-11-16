'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import StockLogo from '@/components/stocks/StockLogo'
import { ArrowLeftIcon, ChartPieSliceIcon, StarIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import EmptyState from '@/components/ui/EmptyState'
import { STOCK_ISSUERS, themeFor } from '@/config/stocks'
import { stocksRequest, useStocksSession } from '@/hooks/stocks/useStocksSession'
import { useStockStars } from '@/hooks/stocks/useStockStars'
import ChainTag from '@/components/stocks/ChainTag'
import StockChart from './StockChart'
import TokenContracts from './TokenContracts'
import TradeTicket from './TradeTicket'
import TradeHistory from '@/components/stocks/TradeHistory'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import styles from './StockDetail.module.scss'

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })
const percent = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, signDisplay: 'exceptZero' })

/** /stocks/market/[ticker]: one stock, its price, and a way to buy it. */
export default function StockDetail({ ticker }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [issuerKey, setIssuerKey] = useState(null)
  const { address } = useEvmWallet()
  const [tradesView, setTradesView] = useState('everyone')
  const stocksSession = useStocksSession()
  const { isStarred, toggle } = useStockStars(stocksSession)

  useEffect(() => {
    stocksRequest(`/api/v1/stocks/market/${encodeURIComponent(ticker)}`, null)
      .then(setData)
      .catch((caught) => setError(caught.message))
  }, [ticker])

  if (error) {
    return (
      <EmptyState size="lg" action={<Link href="/stocks">See every stock</Link>}>
        {error}
      </EmptyState>
    )
  }
  if (!data) return <Spinner size={24} label="Loading stock" />

  const { stock, charts } = data
  const listing = stock.listings.find((item) => item.issuer === issuerKey) ?? stock.listings[0]
  const issuer = STOCK_ISSUERS[listing.issuer]

  return (
    <div className={styles.stock}>
      <Link href="/stocks" className={styles.stock__back}>
        <ArrowLeftIcon size={14} aria-hidden="true" /> Stocks
      </Link>

      <header className={styles.head}>
        <StockLogo src={stock.logo} ticker={stock.ticker} className={styles.head__logo} lazy={false} />
        <div className={styles.head__text}>
          <h1 className={styles.head__title}>
            {stock.name} <span>${stock.ticker}</span>
            <button
              type="button"
              className={clsx(styles.head__star, isStarred(stock.ticker) && styles['head__star--on'])}
              aria-pressed={isStarred(stock.ticker)}
              aria-label={isStarred(stock.ticker) ? `Unstar ${stock.ticker}` : `Star ${stock.ticker}`}
              onClick={() => toggle(stock.ticker)}
            >
              <StarIcon size={20} weight={isStarred(stock.ticker) ? 'fill' : 'regular'} aria-hidden="true" />
            </button>
          </h1>
          <p className={styles.head__price}>
            <strong>{listing.price ? usd.format(listing.price) : '—'}</strong>
            {listing.change24h !== null && (
              <span
                className={clsx(listing.change24h > 0 && styles['head__change--up'], listing.change24h < 0 && styles['head__change--down'])}
              >
                {listing.change24h > 0 ? '▲' : listing.change24h < 0 ? '▼' : ''} {percent.format(listing.change24h)}% today
              </span>
            )}
          </p>
          {stock.themes.length > 0 && (
            <p className={styles.head__themes}>
              {stock.themes.map((id) => (
                <span key={id}>{themeFor(id)?.label ?? id}</span>
              ))}
              {stock.isFund && <span>Fund</span>}
            </p>
          )}
        </div>
      </header>

      {stock.listings.length > 1 && (
        <div className={styles.issuers} role="radiogroup" aria-label="Which token">
          {stock.listings.map((item) => (
            <button
              key={item.issuer}
              type="button"
              role="radio"
              aria-checked={item.issuer === listing.issuer}
              className={clsx(styles.issuers__option, item.issuer === listing.issuer && styles['issuers__option--on'])}
              onClick={() => setIssuerKey(item.issuer)}
            >
              <ChainTag issuer={item.issuer} showChain size="md" />
              <span>
                {item.symbol} · {item.price ? usd.format(item.price) : '—'}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className={styles.grid}>
        {/* The left column: the chart, then the token contracts under it, beside the ticket */}
        <div className={styles.grid__main}>
          <section className={styles.section} aria-label="Price">
            <StockChart
              key={listing.issuer}
              ticker={stock.ticker}
              issuer={listing.issuer}
              initialPoints={charts[listing.issuer] ?? []}
              label={`${listing.symbol} on ${issuer.chainName}`}
            />
            <div className={styles.actions}>
              <Link href={`/stocks?include=${encodeURIComponent(stock.ticker)}&issuer=${listing.issuer}`} className={styles.actions__link}>
                <ChartPieSliceIcon size={15} aria-hidden="true" /> Build a basket with ${stock.ticker}
              </Link>
            </div>
          </section>
          <div className={styles.grid__contracts}>
            <TokenContracts listings={stock.listings} />
          </div>
        </div>
        <TradeTicket key={listing.issuer} stock={stock} listing={listing} />
      </div>

      <section className={styles.section} aria-labelledby="trades-title">
        <div className={styles.trades__head}>
          <h2 id="trades-title" className={styles.section__title}>
            Trades
          </h2>
          {address && (
            <div className={styles.trades__switch} role="tablist" aria-label="Whose trades">
              {[
                ['everyone', 'Everyone'],
                ['mine', 'Mine'],
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tradesView === key}
                  className={clsx(styles.trades__tab, tradesView === key && styles['trades__tab--on'])}
                  onClick={() => setTradesView(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        {address && tradesView === 'mine' ? (
          <TradeHistory owner={address} ticker={stock.ticker} />
        ) : (
          <TradeHistory everyone ticker={stock.ticker} />
        )}
      </section>

      <p className={styles.stock__fine}>
        {listing.symbol} is a tokenized stock issued by {issuer.label}: an onchain token that tracks the share price, not the share itself.
        Not available to U.S. persons or in restricted jurisdictions. Information only, not financial advice.
      </p>
    </div>
  )
}
