'use client'

import { useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import { LightningIcon } from '@phosphor-icons/react'
import Profile from '@/components/Profile'
import StockLogo from '@/components/stocks/StockLogo'
import { Spinner } from '@/components/Loading'
import { STOCK_ISSUERS } from '@/config/stocks'
import { bpsLabel } from '@/lib/stocks/basket'
import styles from './BasketCard.module.scss'

const STATUS_LABELS = { proposed: 'Proposal', active: 'Live' }
const LOGOS_SHOWN = 5

// What the quick action does on the owner's own basket, by where the basket is
const ownAction = (basket) => {
  if (basket.status === 'proposed') return 'Buy'
  return basket.needsRebalance ? 'Rebalance' : 'Add funds'
}

/**
 * One basket in a grid: its stocks' logos, the allocation as a bar in the basket palette, who made
 * it, and two ways in. View opens the basket; the quick action buys it — on the owner's own basket
 * by opening it at its funding step, on anyone else's by copying it first (onCopy), which lands on
 * the copy ready to fund.
 */
export default function BasketCard({ basket, mine = false, onCopy }) {
  const [copying, setCopying] = useState(false)
  const issuer = STOCK_ISSUERS[basket.issuer]
  const picks = new Map((basket.research?.picks ?? []).map((pick) => [pick.address, pick]))
  const weights = basket.targets?.weights ?? []
  const holdings = weights.map((weight, index) => ({ ...weight, slot: index + 1, pick: picks.get(weight.address) }))
  const tickers = holdings.map((holding) => holding.pick?.ticker).filter(Boolean)
  const href = `/stocks/${basket.id}`

  const copy = async () => {
    setCopying(true)
    try {
      await onCopy?.(basket)
    } finally {
      setCopying(false)
    }
  }

  return (
    <li className={styles.card}>
      <Link href={href} className={styles.card__link}>
        <span className={styles.card__head}>
          <span className={styles.card__logos} aria-hidden="true">
            {holdings.slice(0, LOGOS_SHOWN).map((holding) => (
              <StockLogo key={holding.address} src={holding.pick?.logo} ticker={holding.pick?.ticker} className={styles.card__logo} />
            ))}
            {holdings.length > LOGOS_SHOWN && <span className={clsx(styles.card__logo, styles.card__more)}>+{holdings.length - LOGOS_SHOWN}</span>}
          </span>
          {/* Drift is the owner's business: a visitor only sees whether the basket is live */}
          <span className={clsx(styles.card__status, mine && basket.needsRebalance && styles['card__status--alert'])}>
            {mine && basket.needsRebalance ? 'Needs rebalance' : STATUS_LABELS[basket.status] ?? basket.status}
          </span>
        </span>

        <strong className={styles.card__name}>{basket.name}</strong>
        <span className={styles.card__tickers}>{tickers.slice(0, 6).join(' · ') || 'No picks'}</span>

        <span className={styles.card__bar} aria-label={`${holdings.map((holding) => `${holding.pick?.ticker ?? '?'} ${bpsLabel(holding.bps)}`).join(', ')}, cash ${bpsLabel(basket.targets?.cashBps)}`}>
          {holdings.map((holding) =>
            holding.bps > 0 ? <span key={holding.address} className={clsx(styles.card__segment, styles[`card__segment--s${holding.slot}`])} style={{ flexGrow: holding.bps }} /> : null,
          )}
          {basket.targets?.cashBps > 0 && <span className={clsx(styles.card__segment, styles['card__segment--cash'])} style={{ flexGrow: basket.targets.cashBps }} />}
        </span>

        <span className={styles.card__meta}>
          {issuer?.label} on {issuer?.chainName} · {bpsLabel(basket.targets?.cashBps)} cash
        </span>
      </Link>

      <div className={styles.card__foot}>
        {basket.owner && (
          <span className={styles.card__creator}>
            <Profile creator={basket.owner} networkId={issuer?.chainId} variant="imageOnly" size={26} fingerprint={false} />
          </span>
        )}
        <span className={styles.card__actions}>
          <Link href={href} className={styles.card__view}>
            View
          </Link>
          {mine ? (
            <Link href={href} className={styles.card__buy}>
              <LightningIcon size={14} weight="fill" aria-hidden="true" /> {ownAction(basket)}
            </Link>
          ) : (
            <button type="button" className={styles.card__buy} onClick={copy} disabled={copying}>
              {copying ? <Spinner size={14} label="Copying" /> : <LightningIcon size={14} weight="fill" aria-hidden="true" />} Quick buy
            </button>
          )}
        </span>
      </div>
    </li>
  )
}
