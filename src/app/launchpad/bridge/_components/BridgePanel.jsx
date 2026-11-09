'use client'

import { useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import clsx from 'clsx'
import useSWR from 'swr'
import { getAddress, isAddress } from 'viem'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { ArrowRightIcon, ArrowUpRightIcon, CheckIcon, MagnifyingGlassIcon } from '@phosphor-icons/react'
import EmptyState from '@/components/ui/EmptyState'
import Shimmer from '@/components/ui/Shimmer'
import { LaunchArt } from '@/components/launchpad/LaunchCard'
import { launchChainById } from '@/config/launchpadChains'
import { fetchData, useLaunch, useLaunches } from '@/hooks/launchpad/useLaunches'
import { useBalances, useMarkets } from '@/hooks/launchpad/useMarkets'
import { formatAmount, shortAddress, timeAgo } from '@/lib/launchpad/format'
import BridgeCard from '@/app/launchpad/[token]/_components/BridgeCard'
import styles from './BridgePanel.module.scss'

/** Search Hup coins by name, ticker or contract address. */
function CoinSelect({ launches, value, onChange, loading }) {
  const [query, setQuery] = useState('')
  const needle = query.trim().replace(/^\$/, '').toLowerCase()
  const shown = launches.filter((launch) =>
    [launch.name, launch.symbol, launch.token].some((field) => field.toLowerCase().includes(needle))
  )

  return (
    <section className={styles.select} aria-label="Hup coins">
      <div className={styles.select__heading}>
        <h2 className={styles.select__title}>Hup coins</h2>
        {!loading && <span className={styles.select__count}>{new Intl.NumberFormat().format(shown.length)}</span>}
      </div>
      <label className={styles.select__search}>
        <MagnifyingGlassIcon size={15} aria-hidden="true" />
        <input type="search" value={query} placeholder="Name, ticker or address" aria-label="Search Hup coins" onChange={(event) => setQuery(event.target.value)} />
      </label>
      {loading ? <Shimmer className={styles.select__loading} /> : (
        <ul className={styles.select__list}>
          {shown.map((launch) => {
            const active = launch.token.toLowerCase() === value?.toLowerCase()
            return (
              <li key={launch.token}>
                <button
                  type="button"
                  aria-pressed={active}
                  className={clsx(styles.select__option, active && styles['select__option--active'])}
                  onClick={() => onChange(launch.token)}
                >
                  <LaunchArt launch={launch} className={styles.select__art} />
                  <span className={styles.select__name}>
                    <strong>{launch.name}</strong>
                    <span>${launch.symbol} · {shortAddress(launch.token)}</span>
                  </span>
                  {active && <CheckIcon size={14} weight="bold" aria-hidden="true" />}
                </button>
              </li>
            )
          })}
          {!shown.length && <li className={styles.select__none}>No Hup coins match your search.</li>}
        </ul>
      )}
    </section>
  )
}

const STATUS = { sent: 'In flight', delivered: 'Delivered', failed: 'Failed' }

/** The wallet's own bridges, newest first, each with its delivery state and a link to Chainlink's CCIP explorer. */
function RecentBridges({ address, launches, onDelivered }) {
  const inFlight = useRef(null)
  const { data } = useSWR(address ? `/api/v1/launchpad/transfers?sender=${address}&limit=10` : null, fetchData, {
    // Every 15s while something is on its way; a landed bridge never changes again
    refreshInterval: (latest) => (latest?.some((transfer) => transfer.status === 'sent') ? 15_000 : 0),
    onSuccess: (latest) => {
      const sent = new Set(latest.filter((transfer) => transfer.status === 'sent').map((transfer) => transfer.txHash))
      if (inFlight.current && [...inFlight.current].some((hash) => !sent.has(hash))) onDelivered?.()
      inFlight.current = sent
    },
  })
  const bySymbol = useMemo(() => Object.fromEntries(launches.map((launch) => [launch.token.toLowerCase(), launch])), [launches])

  return (
    <section className={styles.recent}>
      <h2 className={styles.recent__title}>Your recent bridges</h2>
      {!address ? (
        <EmptyState size="sm">Connect a wallet to see your bridges.</EmptyState>
      ) : !data?.length ? (
        <EmptyState size="sm">No bridges yet.</EmptyState>
      ) : (
        <ul className={styles.recent__list}>
          {data.map((transfer) => {
            const launch = bySymbol[transfer.token.toLowerCase()]
            const source = launchChainById(transfer.sourceChainId)
            const destination = launchChainById(transfer.destChainId)
            return (
              <li key={transfer.txHash} className={styles.recent__row}>
                <span className={styles.recent__route}>
                  {source && <img src={source.iconUrl} alt={source.name} width={18} height={18} />}
                  <ArrowRightIcon size={12} aria-hidden="true" />
                  {destination && <img src={destination.iconUrl} alt={destination.name} width={18} height={18} />}
                </span>
                <span className={styles.recent__amount}>
                  {formatAmount(transfer.amountWei)} {launch ? `$${launch.symbol}` : shortAddress(transfer.token)}
                </span>
                <span className={clsx(styles.recent__status, styles[`recent__status--${transfer.status}`])}>
                  {STATUS[transfer.status]}
                  <span className={styles.recent__when}> · {timeAgo(transfer.createdAt)}</span>
                </span>
                <a href={`https://ccip.chain.link/tx/${transfer.txHash}`} target="_blank" rel="noopener noreferrer" className={styles.recent__track}>
                  Track
                  <ArrowUpRightIcon size={12} aria-hidden="true" />
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/**
 * Bridge Panel
 * Pick any coin, then the same bridge card its own page carries: one CCIP send path for the app.
 * `?token=` preselects a coin, so a coin page or a share can link straight here.
 */
export default function BridgePanel({ initialToken }) {
  const { address } = useEvmWallet()
  const { data: launches = [], isLoading: listing, error: listError } = useLaunches({ limit: 100 })
  const [picked, setPicked] = useState(initialToken && isAddress(initialToken) ? getAddress(initialToken) : null)
  const token = picked ?? launches[0]?.token ?? null

  const { data: launch, error: launchError, mutate } = useLaunch(token)
  const { data: markets, mutate: refreshMarkets } = useMarkets(launch)
  const { data: balances, mutate: refreshBalances } = useBalances(launch, address)
  const refresh = () => Promise.all([mutate(), refreshMarkets(), refreshBalances()])

  if (listError) return <EmptyState size="sm">Hup coins could not be loaded. Please try again.</EmptyState>
  if (!listing && !launches.length && !picked) {
    return (
      <EmptyState
        action={
          <Link href="/launchpad/launch" className={styles.cta}>
            Launch the first one
          </Link>
        }
      >
        No coins to bridge yet.
      </EmptyState>
    )
  }

  return (
    <div className={styles.panel}>
      <CoinSelect launches={launches} value={token} onChange={setPicked} loading={listing} />
      <div className={styles.panel__main}>
        {launch ? (
          <>
            <div className={styles.panel__selected}>
              <LaunchArt launch={launch} className={styles.panel__art} />
              <div className={styles.panel__identity}>
                <strong>{launch.name}</strong>
                <span>${launch.symbol} · {shortAddress(launch.token)}</span>
              </div>
              <Link href={`/launchpad/${launch.token}`} className={styles.panel__coin}>
                Trade <ArrowUpRightIcon size={14} aria-hidden="true" />
              </Link>
            </div>
            <BridgeCard key={launch.token} launch={launch} markets={markets} balances={balances} onDone={refresh} />
          </>
        ) : (
          launchError ? <EmptyState size="sm">This Hup coin could not be loaded. Choose another Hup coin or try again.</EmptyState> : <Shimmer className={styles.panel__loading} />
        )}
      </div>
      <RecentBridges address={address} launches={launches} onDelivered={refresh} />
    </div>
  )
}

