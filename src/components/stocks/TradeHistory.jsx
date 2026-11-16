'use client'

import Link from 'next/link'
import clsx from 'clsx'
import useSWR from 'swr'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { Spinner } from '@/components/Loading'
import EmptyState from '@/components/ui/EmptyState'
import Profile from '@/components/Profile'
import { appChains } from '@/config/contracts'
import styles from './TradeHistory.module.scss'

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })
const shares = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 })
const when = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

/** The history endpoint's key, so a trade elsewhere on the page can refresh every list showing it. */
export const tradeHistoryKey = (owner, ticker, everyone = false) => {
  const tickerPart = ticker ? `&ticker=${encodeURIComponent(ticker)}` : ''
  if (everyone) return `/api/v1/stocks/trades?scope=all${tickerPart}`
  return owner ? `/api/v1/stocks/trades?owner=${owner}${tickerPart}` : null
}

const fetchTrades = async (url) => {
  const response = await fetch(url)
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) throw new Error(json?.error || 'History unavailable')
  return json.data.trades
}

const explorerTx = (chainId, hash) => {
  const base = appChains.find((chain) => chain.id === chainId)?.blockExplorers?.default?.url
  return base ? `${base.replace(/\/$/, '')}/tx/${hash}` : null
}

/**
 * Stock trades, newest first, each with its transaction. A wallet's own (`owner`): its stock-page
 * trades and its basket trades. Everyone's (`everyone`): the latest stock-page trades through Hup,
 * each with the trader's profile. With `ticker`, only that stock's, and the ticker column drops.
 */
export default function TradeHistory({ owner = null, ticker = null, everyone = false }) {
  const {
    data: trades,
    error,
    isLoading,
  } = useSWR(tradeHistoryKey(owner, ticker, everyone), fetchTrades, {
    revalidateOnFocus: false,
    // Everyone's feed moves on its own; a wallet's own only when it trades (the ticket refreshes it)
    refreshInterval: everyone ? 30_000 : 0,
  })

  if (!owner && !everyone) return null
  if (isLoading) return <Spinner size={20} label="Loading your trades" />
  if (error) return <EmptyState>Your trade history can’t be loaded right now.</EmptyState>
  if (!trades?.length) {
    const subject = everyone ? 'on Hup' : 'from this wallet'
    return <EmptyState>{ticker ? `No trades in ${ticker} ${subject} yet.` : `No stock trades ${subject} yet.`}</EmptyState>
  }

  return (
    <ul
      className={styles.history}
      aria-label={
        everyone
          ? ticker
            ? `Recent ${ticker} trades on Hup`
            : 'Recent stock trades on Hup'
          : ticker
            ? `Your ${ticker} trades`
            : 'Your stock trades'
      }
    >
      {trades.map((trade) => {
        const link = explorerTx(trade.chainId, trade.txHash)
        const price = trade.shares ? trade.usd / trade.shares : null
        return (
          <li key={`${trade.txHash}-${trade.token}`} className={styles.history__row}>
            <span className={clsx(styles.history__side, styles[`history__side--${trade.side}`])}>
              {trade.side === 'buy' ? 'Buy' : 'Sell'}
            </span>
            <span className={styles.history__what}>
              {everyone && trade.owner && (
                <span className={styles.history__trader}>
                  <Profile
                    creator={trade.owner}
                    networkId={trade.chainId}
                    variant="fullWithoutTime"
                    size={22}
                    showAddress={false}
                    fingerprint={false}
                  />
                </span>
              )}
              {!ticker && trade.ticker && (
                <Link href={`/stocks/market/${encodeURIComponent(trade.ticker)}`} className={styles.history__ticker}>
                  {trade.ticker}
                </Link>
              )}
              <span>
                {trade.shares !== null ? `${shares.format(trade.shares)} shares` : 'Shares not recorded'}
                {price ? ` at ${usd.format(price)}` : ''}
              </span>
              {trade.source === 'basket' && (
                <Link href={`/stocks/${trade.basketId}`} className={styles.history__tag}>
                  Basket
                </Link>
              )}
            </span>
            <strong className={styles.history__usd}>{usd.format(trade.usd)}</strong>
            <span className={styles.history__when}>
              {when.format(new Date(trade.createdAt))}
              {link && (
                <a href={link} target="_blank" rel="noopener noreferrer" aria-label="View transaction" className={styles.history__link}>
                  <ArrowSquareOutIcon size={14} aria-hidden="true" />
                </a>
              )}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
