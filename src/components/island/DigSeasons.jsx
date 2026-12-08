'use client'

/**
 * @file components/island/DigSeasons.jsx
 * @description The leaderboard's Seasons tab: every LYX jackpot season so far, newest first, with
 * its prize, who found the chest, and a link to the transfer that paid them, so anyone can check
 * the prize really went out. Open to everyone (lib/islandDig's listPublicSeasons).
 */

import useSWR from 'swr'
import clsx from 'clsx'
import { lukso } from 'wagmi/chains'
import { ArrowUpRightIcon } from '@phosphor-icons/react'
import { sameAddress } from '@/lib/address'
import Profile from '@/components/Profile'
import { ContentSpinner } from '@/components/Loading'
import styles from './DigSeasons.module.scss'

const SEASONS_URL = '/api/v1/islands/seasons'
const lyx = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

const getJson = async (url) => {
  const response = await fetch(url, { cache: 'no-store' })
  const result = await response.json()
  if (!result.success) throw new Error(result.error || 'Could not load the seasons')
  return result.data
}

/** A season's dates, "Dec 1 – Dec 8", ending when its chest was found if it was. */
const span = (season) => `${day.format(season.startsAt)} – ${day.format(season.wonAt ?? season.endsAt)}`

/** @param {string|undefined} props.address the connected wallet, marked when it won */
export default function DigSeasons({ address }) {
  const { data, error } = useSWR(SEASONS_URL, getJson, { refreshInterval: 120_000, keepPreviousData: true })

  if (error && !data) return <p className={styles.seasons__note}>{error.message}</p>
  if (!data) return <ContentSpinner />
  if (!data.length) return <p className={styles.seasons__note}>No jackpot seasons yet. The first one is coming.</p>

  return (
    <section className={styles.seasons} aria-label="Jackpot seasons">
      <p className={styles.seasons__note}>Each season hides a LYX jackpot chest. The first to find all four golden pieces and dig it up wins.</p>
      <ol className={styles.seasons__list}>
        {data.map((season) => (
          <li key={season.id} className={clsx(styles.seasons__row, sameAddress(season.winner, address) && styles['seasons__row--you'])}>
            <div className={styles.seasons__head}>
              <strong className={styles.seasons__name}>🏴‍☠️ {season.name}</strong>
              <span className={styles.seasons__prize}>{lyx.format(season.prizeLyx)} LYX</span>
            </div>
            <div className={styles.seasons__foot}>
              <span className={styles.seasons__when}>{span(season)}</span>
              {season.running ? (
                <span className={clsx(styles.seasons__status, styles['seasons__status--live'])}>Running now</span>
              ) : season.winner ? (
                <span className={styles.seasons__winner}>
                  Found by <Profile creator={season.winner} variant="compact" size={16} fingerprint={false} minimal badgeSize="xs" />
                </span>
              ) : (
                <span className={styles.seasons__status}>Not found</span>
              )}
            </div>
            {season.winner && (
              <div className={styles.seasons__paid}>
                {season.paidTx ? (
                  <a href={`${lukso.blockExplorers.default.url}/tx/${season.paidTx}`} target="_blank" rel="noreferrer" className={styles.seasons__proof}>
                    Prize paid <ArrowUpRightIcon size={12} weight="bold" aria-hidden="true" />
                  </a>
                ) : (
                  <span className={styles.seasons__status}>Prize on its way</span>
                )}
              </div>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
