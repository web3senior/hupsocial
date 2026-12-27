'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import useSWR from 'swr'
import clsx from 'clsx'
import { useConnection } from 'wagmi'
import { CaretDownIcon } from '@phosphor-icons/react'
import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useClientMounted } from '@/hooks/useClientMount'
import { openConnect } from '@/lib/connectDialog'
import Profile from '@/components/Profile'
import ProgressBar from '@/components/ui/ProgressBar'
import RankChange from './RankChange'
import ScoreParts from './ScoreParts'
import { MAIN_SORT, fetchStanding, formatNumber, formatWorth, standingsUrl } from './ranking'
import styles from './MyStanding.module.scss'

/**
 * Your Hup card: the connected wallet's place on the leaderboard, in one quiet row. Rank, score, and
 * how far the next place is; where the points come from opens on request.
 */
export default function MyStanding() {
  const mounted = useClientMounted()
  const { address, isConnecting, isReconnecting } = useConnection()
  const { isConnected: hasOtherWallet } = useActiveWallet()

  // The server never knows the wallet, and the browser takes a moment to pick it up again
  if (!mounted || (!address && (isConnecting || isReconnecting))) return <MyStandingSkeleton />
  if (address) return <Standing key={address} address={address} />
  // The leaderboard ranks EVM wallets, so a Solana one has no place to show
  return hasOtherWallet ? null : <Invitation />
}

/** How far it is to the place ahead, on the way up from the place behind. The leader's is its lead. */
function gapTo({ value, ahead, behind }) {
  if (ahead) {
    const from = Math.min(behind?.value ?? 0, value)
    return {
      percent: ahead.value > from ? ((value - from) / (ahead.value - from)) * 100 : 100,
      text: ahead.value > value ? `${formatNumber(ahead.value - value)} to reach #${formatNumber(ahead.position)}` : `Level with #${formatNumber(ahead.position)}`,
    }
  }
  return { percent: 100, text: behind ? `${formatNumber(value - behind.value)} ahead of #${formatNumber(behind.position)}` : 'First on the leaderboard' }
}

function Standing({ address }) {
  const [open, setOpen] = useState(false)
  const partsId = useId()
  const { data, error, isLoading, isValidating, mutate } = useSWR(standingsUrl({ wallet: address }), fetchStanding)

  if (error && !data) {
    return (
      <Tile who={address}>
        <p className={styles.mine__note}>Your standing didn&rsquo;t load.</p>
        <button type="button" className={styles.mine__button} disabled={isValidating} onClick={() => mutate()}>
          Try again
        </button>
      </Tile>
    )
  }
  if (isLoading || !data) return <Tile who={address} busy><Loading /></Tile>

  const { row, ahead, behind, ranked, comparedTo } = data
  if (!row) {
    return (
      <Tile who={address}>
        <p className={styles.mine__note}>Not ranked yet. Posts, comments and likes earn your first points.</p>
        <Link href="/" className={styles.mine__button}>
          Go to the feed
        </Link>
      </Tile>
    )
  }

  const value = row[MAIN_SORT.field] ?? 0
  const gap = gapTo({ value, ahead, behind })

  return (
    <Tile who={address}>
      <Figures
        figures={[
          {
            term: 'Rank',
            value: `#${formatNumber(row.rank)}`,
            aside: <>
              {ranked && <span className={styles.mine__of}>of {formatNumber(ranked)}</span>}
              <RankChange place={row.rank} previous={row.previous_rank} comparedTo={comparedTo} worded />
            </>,
          },
          { term: MAIN_SORT.label, value: formatWorth(value) },
        ]}
      />

      <div className={styles.mine__gap}>
        <ProgressBar percent={gap.percent} color="var(--text)" gradient={false} height={4} decorative />
        <span>{gap.text}</span>
      </div>

      <button type="button" className={styles.mine__toggle} aria-expanded={open} aria-controls={open ? partsId : undefined} onClick={() => setOpen(!open)}>
        Breakdown
        <CaretDownIcon size={14} weight="bold" aria-hidden="true" />
      </button>

      {open && (
        <section id={partsId} className={styles.mine__parts} aria-label="Where your points come from">
          <ScoreParts row={row} />
        </section>
      )}
    </Tile>
  )
}

function Tile({ who, busy = false, children }) {
  return (
    <section className={styles.mine} aria-label="Your Hup card" aria-busy={busy || undefined}>
      <Profile creator={who} variant="fullWithoutTime" className={styles.mine__who} />
      {children}
    </section>
  )
}

/** The figures and the way to the next place, shimmering where they will stand. */
function Loading() {
  return (
    <>
      <div className={styles.mine__figures} aria-hidden="true">
        {['7rem', '4.5rem'].map((width) => (
          <div key={width} className={styles.mine__figure}>
            <span className={styles.mine__shimmer} data-term />
            <span className={styles.mine__shimmer} data-tall style={{ width }} />
          </div>
        ))}
      </div>
      <div className={clsx(styles.mine__gap, styles['mine__gap--loading'])} aria-hidden="true">
        <span className={styles.mine__shimmer} data-thin />
        <span className={styles.mine__shimmer} style={{ width: '6rem' }} />
      </div>
    </>
  )
}

/** Rank and points side by side. */
function Figures({ figures }) {
  return (
    <dl className={styles.mine__figures}>
      {figures.map(({ term, value, aside }) => (
        <div key={term} className={styles.mine__figure}>
          <dt>{term}</dt>
          <dd>
            <strong>{value}</strong>
            {aside}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function Invitation() {
  return (
    <section className={styles.mine} aria-label="Your Hup card">
      <p className={styles.mine__note}>
        <strong>See where you stand.</strong> Connect a wallet to follow your rank and what your points are made of.
      </p>
      <button type="button" className={styles.mine__button} onClick={() => openConnect()}>
        Connect wallet
      </button>
    </section>
  )
}

export function MyStandingSkeleton() {
  return (
    <div className={styles.mine} aria-hidden="true">
      <span className={styles.mine__whoShape}>
        <span className={styles.mine__shimmer} data-round />
        <span className={styles.mine__shimmer} style={{ width: '7rem' }} />
      </span>
      <Loading />
    </div>
  )
}
