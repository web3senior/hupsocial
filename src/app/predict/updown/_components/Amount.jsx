'use client'

import clsx from 'clsx'
import { formatEther } from 'viem'
import { useNativePrice } from '@/hooks/useNativePrice'
import styles from './Amount.module.scss'

const LUKSO = 42
const usdFormat = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** LYX/USD from the app's shared price feed (cached, refreshed every two minutes); null when unknown. */
export const useLyxUsd = () => useNativePrice(LUKSO)

/** "9.6 LYX" */
export const lyxText = (wei) => `${Number(formatEther(wei)).toLocaleString(undefined, { maximumFractionDigits: 2 })} LYX`

/** "$3.58", or "<$0.01" for dust; null without a price. */
export const usdText = (wei, price) => {
  if (!price) return null
  const usd = Number(formatEther(wei)) * price
  return usd > 0 && usd < 0.01 ? '<$0.01' : usdFormat.format(usd)
}

/** Dollars when there's a price, LYX otherwise: for tight spots that hold one figure. */
export const shortMoney = (wei, price) => usdText(wei, price) ?? lyxText(wei)

/** "$3.58 (9.6 LYX)" for sentences, buttons and toasts; just "9.6 LYX" without a price. */
export const moneyText = (wei, price, sign = '') => {
  const usd = usdText(wei, price)
  return usd ? `${sign}${usd} (${sign}${lyxText(wei)})` : `${sign}${lyxText(wei)}`
}

/**
 * An amount in dollars first with the LYX it really is underneath (`stack`) or beside it. Bets
 * and payouts are LYX onchain; the dollars are a reading at today's price, so they lead for
 * clarity but the LYX figure always stays in view. Without a price it shows LYX alone.
 * @param {{ wei: bigint, sign?: string, stack?: boolean, className?: string }} props
 */
export default function Amount({ wei, sign = '', stack = false, className }) {
  const price = useLyxUsd()
  const usd = usdText(wei, price)
  if (!usd) return <span className={className}>{`${sign}${lyxText(wei)}`}</span>
  return (
    <span className={clsx(styles.amount, stack && styles['amount--stack'], className)}>
      <span className={styles.amount__usd}>{`${sign}${usd}`}</span>
      <small className={styles.amount__lyx}>{`${sign}${lyxText(wei)}`}</small>
    </span>
  )
}
