'use client'

import Link from 'next/link'
import { Rise } from 'cube-motion/react'
import { HandCoinsIcon } from '@phosphor-icons/react'
import { coinInfo } from '@/config/updownCoins'
import { Spinner } from '@/components/Loading'
import CoinLogo from './CoinLogo'
import { lengthLabel } from './MarketsList'
import { moneyText, useLyxUsd } from './Amount'
import styles from './ClaimsSection.module.scss'

/**
 * The one place to collect Up or Down money: every market where the wallet has winnings or
 * refunds waiting, on the live contract and the retired one, each claimable alone or all at once.
 * Hidden while there is nothing to claim.
 * @param {Object} props
 * @param {ReturnType<typeof import('./useClaims').default>} props.claims
 */
export default function ClaimsSection({ claims }) {
  const lyxUsd = useLyxUsd()
  const { rows, total, busy, claim } = claims
  if (!rows.length) return null

  const working = (label) => (
    <>
      <Spinner size={14} color="currentColor" />
      {label}
    </>
  )

  return (
    <Rise as="section" id="predict-claims" className={styles.claims} aria-labelledby="predict-claims-title">
      <header className={styles.claims__head}>
        <span className={styles.claims__icon} aria-hidden="true">
          <HandCoinsIcon size={22} weight="fill" />
        </span>
        <div className={styles.claims__intro}>
          <h2 id="predict-claims-title" className={styles.claims__title}>
            {moneyText(total, lyxUsd)} ready to claim
          </h2>
          <p className={styles.claims__text}>
            Winnings and refunds from your Up or Down rounds.
            {rows.length > 1 ? ` Claiming all sends ${rows.length} transactions, one per market.` : ''}
          </p>
        </div>
        <button type="button" className={styles.claims__all} disabled={Boolean(busy)} onClick={() => claim(rows, `Claimed ${moneyText(total, lyxUsd)}`)}>
          {busy === 'all' ? working('Claiming…') : rows.length > 1 ? 'Claim all' : 'Claim'}
        </button>
      </header>

      {rows.length > 1 && (
        <ul className={styles.claims__list}>
          {rows.map((row) => (
            <li key={row.key} className={styles.claims__row}>
              <CoinLogo symbol={row.symbol} size={32} />
              <span className={styles.claims__market}>
                {row.legacy ? (
                  <span>
                    {coinInfo(row.symbol).name} Up or Down {lengthLabel(row.duration)}
                  </span>
                ) : (
                  <Link href={`/predict/updown/${row.marketId}`}>
                    {coinInfo(row.symbol).name} Up or Down {lengthLabel(row.duration)}
                  </Link>
                )}
                <small>
                  {row.epochs.length} round{row.epochs.length === 1 ? '' : 's'}
                  {row.legacy && <span className={styles.claims__tag}>Previous contract</span>}
                </small>
              </span>
              <strong className={styles.claims__amount}>{moneyText(row.amount, lyxUsd)}</strong>
              <button type="button" className={styles.claims__one} disabled={Boolean(busy)} onClick={() => claim([row], `Claimed ${moneyText(row.amount, lyxUsd)}`)}>
                {busy === row.key ? working('Claiming') : 'Claim'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Rise>
  )
}
