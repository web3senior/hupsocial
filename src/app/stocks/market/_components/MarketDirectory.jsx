'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { MagnifyingGlassIcon, StarIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import EmptyState from '@/components/ui/EmptyState'
import OptionPicker from '@/components/ui/OptionPicker'
import Pagination from '@/components/ui/Pagination'
import { getChainIconUrl } from '@/lib/chains'
import ChainTag from '@/components/stocks/ChainTag'
import StockLogo from '@/components/stocks/StockLogo'
import TradeHistory from '@/components/stocks/TradeHistory'
import { STOCK_ISSUERS, STOCK_THEMES } from '@/config/stocks'
import { stocksRequest, useStocksSession } from '@/hooks/stocks/useStocksSession'
import { useStockStars } from '@/hooks/stocks/useStockStars'
import { useStockHoldings } from '@/hooks/stocks/useStockHoldings'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { MarketStats, MoversRail } from './MarketOverview'
import MarketHero from './MarketHero'
import styles from './MarketDirectory.module.scss'

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const percent = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, signDisplay: 'exceptZero' })

// Rows per page; search and filters run over every stock, then the results are paged
const PAGE_ROWS = 25

const SORTS = {
  movers: {
    label: 'Biggest movers',
    note: 'The largest moves today, up or down',
    compare: (a, b) => Math.abs(b.change24h ?? 0) - Math.abs(a.change24h ?? 0),
  },
  gainers: { label: 'Top gainers', note: 'Up the most today', compare: (a, b) => (b.change24h ?? -Infinity) - (a.change24h ?? -Infinity) },
  losers: { label: 'Top losers', note: 'Down the most today', compare: (a, b) => (a.change24h ?? Infinity) - (b.change24h ?? Infinity) },
  name: { label: 'A to Z', note: 'By ticker', compare: (a, b) => a.ticker.localeCompare(b.ticker) },
}

// The pickers' options, built once: themes, issuers with their chain's logo, and the sorts
const THEME_OPTIONS = [{ value: '', label: 'All themes' }, ...STOCK_THEMES.map((item) => ({ value: item.id, label: item.label }))]
const chainIcon = (chainId) => {
  const src = getChainIconUrl(chainId)
  return src ? <img src={src} alt="" width={16} height={16} /> : null
}
const ISSUER_OPTIONS = [
  { value: '', label: 'All issuers', note: Object.values(STOCK_ISSUERS).map((item) => item.chainName).join(', ') },
  ...Object.values(STOCK_ISSUERS).map((item) => ({
    value: item.key,
    label: item.label,
    note: `Cash in ${item.cash.symbol} on ${item.chainName}`,
    icon: chainIcon(item.chainId),
  })),
]
const SORT_OPTIONS = Object.entries(SORTS).map(([value, item]) => ({ value, label: item.label, note: item.note }))

const shares = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 })

/** A position as one short line: "0.52 · $86.10". */
const heldLabel = (held) => `${shares.format(held.shares)} · ${usd.format(held.usd)}`

/**
 * The top of /stocks, laid out like the launchpad: the market in numbers, today's biggest movers,
 * then every tokenized stock Hup can trade, searchable and filterable. Baskets follow below it.
 */
export default function MarketDirectory() {
  const [market, setMarket] = useState(null)
  const [error, setError] = useState(null)
  const [query, setQuery] = useState('')
  const [theme, setTheme] = useState('')
  const [issuer, setIssuer] = useState('')
  const [sort, setSort] = useState('movers')
  const [page, setPage] = useState(1)
  // all | starred | held: which stocks the list shows
  const [view, setView] = useState('all')
  const listRef = useRef(null)
  const listHeadRef = useRef(null)
  const stocksSession = useStocksSession()
  const { stars, isStarred, toggle } = useStockStars(stocksSession)
  const { address } = useEvmWallet()
  const { holdings } = useStockHoldings(market?.stocks ?? null, address ?? null)
  // A new search or filter starts again on the first page of its results
  const filter = (setter) => (event) => {
    setter(event.target.value)
    setPage(1)
  }
  // The pickers hand over the value itself, not an event
  const pick = (setter) => (value) => {
    setter(value)
    setPage(1)
  }

  useEffect(() => {
    stocksRequest('/api/v1/stocks/market', null)
      .then(setMarket)
      .catch((caught) => setError(caught.message))
  }, [])

  const rows = useMemo(() => {
    if (!market) return []
    const needle = query.trim().toLowerCase().replace(/^\$/, '')
    return (
      market.stocks
        .filter((row) => !needle || row.ticker.toLowerCase().includes(needle) || row.name.toLowerCase().includes(needle))
        .filter((row) => !theme || row.themes.includes(theme))
        .filter((row) => !issuer || row.listings.some((listing) => listing.issuer === issuer))
        .filter((row) => view === 'all' || (view === 'starred' ? stars.has(row.ticker) : holdings.has(row.ticker)))
        // Starred first, then what the wallet holds, then the chosen order
        .sort(
          (a, b) =>
            Number(stars.has(b.ticker)) - Number(stars.has(a.ticker)) ||
            Number(holdings.has(b.ticker)) - Number(holdings.has(a.ticker)) ||
            SORTS[sort].compare(a, b)
        )
    )
  }, [market, query, theme, issuer, sort, view, stars, holdings])

  if (error) return <EmptyState size="lg">{error}</EmptyState>
  if (!market) return <Spinner size={24} label="Loading the stock market" />

  const down = market.issuers.filter((item) => !item.available)

  return (
    <div className={styles.market}>
      <MarketHero stocks={market.stocks} onBrowse={() => listHeadRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />

      <MarketStats stocks={market.stocks} hup={market.hup} />
      <MoversRail stocks={market.stocks} />

      <div ref={listHeadRef} className={styles.market__listHead}>
        <h2 className={styles.market__section}>All stocks</h2>
        <div className={styles.views} role="tablist" aria-label="Show">
          {[
            ['all', 'All'],
            ['starred', `Starred${stars.size ? ` (${stars.size})` : ''}`],
            ...(address ? [['held', `You hold${holdings.size ? ` (${holdings.size})` : ''}`]] : []),
            // Everyone's latest trades through Hup; the wallet's own under History
            ['activity', 'Activity'],
            ...(address ? [['history', 'History']] : []),
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={view === key}
              className={clsx(styles.views__tab, view === key && styles['views__tab--on'])}
              onClick={() => {
                setView(key)
                setPage(1)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {view === 'history' ? (
        <TradeHistory owner={address} />
      ) : view === 'activity' ? (
        <TradeHistory everyone />
      ) : (
        <>
          <div className={styles.filters} role="search">
            <label className={styles.filters__search}>
              <MagnifyingGlassIcon size={16} aria-hidden="true" />
              <input type="search" value={query} onChange={filter(setQuery)} placeholder="Search NVDA, Apple…" aria-label="Search stocks" />
            </label>
            <OptionPicker
              value={theme}
              onChange={pick(setTheme)}
              options={THEME_OPTIONS}
              ariaLabel="Theme"
              triggerClassName={styles.filters__trigger}
              panelClassName={styles.filters__panel}
            />
            <OptionPicker
              value={issuer}
              onChange={pick(setIssuer)}
              options={ISSUER_OPTIONS}
              ariaLabel="Issuer"
              triggerClassName={styles.filters__trigger}
              panelClassName={styles.filters__panel}
            />
            <OptionPicker
              value={sort}
              onChange={pick(setSort)}
              options={SORT_OPTIONS}
              ariaLabel="Sort"
              placement="bottom-end"
              triggerClassName={styles.filters__trigger}
              panelClassName={styles.filters__panel}
            />
          </div>

          {down.length > 0 && (
            <p className={styles.market__notice} role="status">
              {down.map((item) => item.label).join(' and ')} {down.length === 1 ? 'is' : 'are'} unreachable right now, so{' '}
              {down.length === 1 ? 'its' : 'their'} stocks are missing.
            </p>
          )}

          {rows.length === 0 ? (
            <EmptyState>
              {view === 'starred'
                ? 'No starred stocks yet. Tap the star next to a stock to keep it at the top.'
                : view === 'held'
                  ? 'This wallet holds none of these stocks yet.'
                  : 'No stock matches those filters.'}
            </EmptyState>
          ) : (
            <ul ref={listRef} className={clsx(styles.list, address && styles['list--held'])} aria-label="Stocks">
              <li className={clsx(styles.item, styles['item--head'])} aria-hidden="true">
                <span />
                <span className={clsx(styles.row, styles['row--head'])}>
                  <span>Stock</span>
                  <span>Price</span>
                  <span>24h</span>
                  {address && <span>You hold</span>}
                  <span>Where</span>
                  <span />
                </span>
              </li>
              {rows.slice((page - 1) * PAGE_ROWS, page * PAGE_ROWS).map((row) => {
                const starred = isStarred(row.ticker)
                const held = holdings.get(row.ticker)
                return (
                  <li key={row.ticker} className={styles.item}>
                    <button
                      type="button"
                      className={clsx(styles.star, starred && styles['star--on'])}
                      aria-pressed={starred}
                      aria-label={starred ? `Unstar ${row.ticker}` : `Star ${row.ticker}`}
                      onClick={() => toggle(row.ticker)}
                    >
                      <StarIcon size={16} weight={starred ? 'fill' : 'regular'} aria-hidden="true" />
                    </button>
                    <Link href={`/stocks/market/${encodeURIComponent(row.ticker)}`} className={styles.row}>
                      <span className={styles.row__stock}>
                        <StockLogo src={row.logo} ticker={row.ticker} className={styles.row__logo} />
                        <span className={styles.row__names}>
                          <strong>{row.ticker}</strong>
                          <span>{row.name}</span>
                          {/* On a narrow screen the holding column folds in under the name */}
                          {held && <em className={styles.row__heldInline}>You hold {heldLabel(held)}</em>}
                        </span>
                      </span>
                      <span className={styles.row__price}>{row.price ? usd.format(row.price) : '—'}</span>
                      <span
                        className={clsx(
                          styles.row__change,
                          row.change24h > 0 && styles['row__change--up'],
                          row.change24h < 0 && styles['row__change--down']
                        )}
                      >
                        {row.change24h === null ? '—' : `${percent.format(row.change24h)}%`}
                      </span>
                      {address && (
                        <span className={styles.row__held}>
                          {held ? (
                            <>
                              <strong>{usd.format(held.usd)}</strong>
                              <span>{shares.format(held.shares)} sh</span>
                            </>
                          ) : (
                            '—'
                          )}
                        </span>
                      )}
                      <span className={styles.row__where}>
                        {row.listings.map((listing) => (
                          <ChainTag key={listing.issuer} issuer={listing.issuer} iconOnly size="md" />
                        ))}
                      </span>
                      <span className={styles.row__trade}>Trade</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
          <Pagination
            className={styles.market__pages}
            page={page}
            pages={Math.ceil(rows.length / PAGE_ROWS)}
            label="Stock pages"
            onChange={(next) => {
              setPage(next)
              // Back to the top of the list, not the top of the page
              listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
          />
        </>
      )}

      <p className={styles.market__fine}>
        Prices are market prices of the tokens and hold at the last close on weekends and holidays. Not available to U.S. persons or in
        restricted jurisdictions. Information only, not financial advice.
      </p>
    </div>
  )
}
