'use client'

/**
 * @file components/island/IslandHistory.jsx
 * @description The real estate dialog's History tab (IslandMarket): every deal islands have been
 * through, from each island's first sale by Hup ($25 for a Lagoon island, $15 for a Reef island) to
 * sales between players and transfers. Each tier's first price, last and highest sale and deal count;
 * a chart of prices over time (IslandPriceChart); and the deals themselves, newest first, which can
 * be narrowed to sales between players or first sales and double as the chart's table view. Opened
 * on one island (`focus`), it can show that island alone or all of them.
 */

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { formatEther } from 'viem'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Profile from '@/components/Profile'
import { ContentSpinner } from '@/components/Loading'
import { PLOT_TIERS, findPlot } from '@/config/islandPlots'
import { toRelativeTime } from '@/lib/dateHelper'
import IslandPriceChart, { KIND_LABEL, TIER_ORDER, TierSwatch } from './IslandPriceChart'
import styles from './IslandHistory.module.scss'

// How many deals the list shows at first, and how many more each "Show more" adds
const DEALS_PAGE = 20
// The deal list's filter: every deal, sales between players, or first sales from Hup
const KINDS = [
  { value: 'all', label: 'All deals' },
  { value: 'sale', label: 'Between players' },
  { value: 'first', label: 'First sales' },
]

const usdFormat = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const lyxFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

const lyx = (wei) => `${lyxFormat.format(Number(formatEther(BigInt(wei ?? 0))))} LYX`
const islandName = (plot, names) => names?.get(plot) || `Island #${plot}`
const isHup = (address) => /^0x0{40}$/i.test(address ?? '')

export const historyFetcher = async (url) => {
  const response = await fetch(url, { cache: 'no-store' })
  const result = await response.json()
  if (!result?.success) throw new Error(result?.error || 'Could not load the island history')
  return result.data
}
export const HISTORY_KEY = '/api/v1/islands/market/history'

/** A deal's price as the list shows it: USD for a first sale, LYX (and its USD then) for a resale. */
function DealPrice({ deal }) {
  if (deal.kind === 'gift') return <span className={styles.history__muted}>Transfer</span>
  if (deal.kind === 'first') return <strong>{deal.priceUsd === null ? '—' : usdFormat.format(deal.priceUsd)}</strong>
  return (
    <>
      <strong>{lyx(deal.priceWei)}</strong>
      {deal.priceUsd !== null && <span className={styles.history__muted}>≈ {usdFormat.format(deal.priceUsd)}</span>}
    </>
  )
}

/** @param {{ focus: number|null, names: Map<number, string>, wide?: boolean }} props `wide` draws a taller chart */
export default function IslandHistory({ focus, names, wide = false }) {
  const [scope, setScope] = useState(focus ? 'island' : 'all')
  const [kind, setKind] = useState('all')
  const [shown, setShown] = useState(DEALS_PAGE)
  const plot = scope === 'island' && focus ? focus : null
  const { data, error } = useSWR(`${HISTORY_KEY}${plot ? `?plot=${plot}` : ''}`, historyFetcher, { refreshInterval: 60_000 })

  const deals = useMemo(() => data?.deals ?? [], [data])
  const listed = useMemo(() => (kind === 'all' ? deals : deals.filter((deal) => deal.kind === kind)), [deals, kind])
  // The tiers this view covers: one island's own, or both
  const tiers = useMemo(() => {
    if (!data) return []
    if (plot) {
      const own = findPlot(plot)?.tier
      return own && data.tiers[own] ? [own] : []
    }
    return TIER_ORDER.filter((tier) => data.tiers[tier])
  }, [data, plot])
  // Each tier's highest priced deal, in USD
  const highest = useMemo(() => {
    const top = {}
    for (const deal of deals) {
      if (deal.kind === 'gift' || deal.priceUsd === null) continue
      if (!top[deal.tier] || deal.priceUsd > top[deal.tier]) top[deal.tier] = deal.priceUsd
    }
    return top
  }, [deals])

  if (error) return <p className={styles.history__empty}>{error.message}</p>
  if (!data) return <ContentSpinner />

  return (
    <div className={styles.history}>
      {focus ? (
        <SegmentedControl
          options={[
            { value: 'island', label: islandName(focus, names) },
            { value: 'all', label: 'All islands' },
          ]}
          value={scope}
          onChange={(value) => {
            setScope(value)
            setShown(DEALS_PAGE)
          }}
          label="History of"
          size="sm"
          fullWidth
        />
      ) : null}

      <ul className={styles.history__stats}>
        {tiers.map((tier) => {
          const stat = data.tiers[tier]
          return (
            <li key={tier} className={styles.history__stat}>
              <span className={styles['history__stat-name']}>
                <TierSwatch tier={tier} />
                {stat.name}
              </span>
              <strong>{stat.lastUsd === null ? 'No sales yet' : `Last ${usdFormat.format(stat.lastUsd)}`}</strong>
              <span className={styles.history__muted}>
                Started at {usdFormat.format(stat.firstPriceUsd)}
                {highest[tier] ? ` · highest ${usdFormat.format(highest[tier])}` : ''}
              </span>
              <span className={styles.history__muted}>
                {stat.sales} {stat.sales === 1 ? 'deal' : 'deals'}
                {stat.resales > 0 ? `, ${stat.resales} between players` : ''}
              </span>
            </li>
          )
        })}
      </ul>

      {deals.length > 0 && <IslandPriceChart history={data} plot={plot} names={names} height={wide ? 260 : 190} />}

      {deals.length === 0 ? (
        <p className={styles.history__empty}>
          No deals yet. Islands started at {usdFormat.format(PLOT_TIERS.lagoon.priceUsd)} for a Lagoon island and {usdFormat.format(PLOT_TIERS.reef.priceUsd)} for a Reef island.
        </p>
      ) : (
        <section className={styles.history__deals} aria-label="Past deals">
          <div className={styles.history__bar}>
            <h3 className={styles.history__subtitle}>Past deals</h3>
            <SegmentedControl
              options={KINDS}
              value={kind}
              onChange={(value) => {
                setKind(value)
                setShown(DEALS_PAGE)
              }}
              label="Show"
              size="sm"
            />
          </div>
          {listed.length === 0 ? (
            <p className={styles.history__empty}>{kind === 'sale' ? 'No sales between players yet. List your island, or make an owner an offer, to be the first.' : 'None yet.'}</p>
          ) : (
            <ul className={styles.history__list}>
              {listed.slice(0, shown).map((deal, i) => (
                <li key={`${deal.plot}:${deal.at}:${i}`} className={styles.history__deal}>
                  <div className={styles['history__deal-main']}>
                    <span className={styles['history__deal-title']}>
                      <TierSwatch tier={deal.tier} />
                      <strong>{islandName(deal.plot, names)}</strong>
                      <span className={clsx(styles.history__tag, styles[`history__tag--${deal.kind}`])}>{KIND_LABEL[deal.kind]}</span>
                    </span>
                    <span className={styles.history__parties}>
                      {isHup(deal.from) ? <span className={styles.history__muted}>From Hup to</span> : <Profile creator={deal.from} variant="compact" size={14} fingerprint={false} minimal badgeSize="xs" />}
                      {!isHup(deal.from) && <span className={styles.history__muted} aria-label="to">→</span>}
                      <Profile creator={deal.to} variant="compact" size={14} fingerprint={false} minimal badgeSize="xs" />
                    </span>
                  </div>
                  <div className={styles['history__deal-side']}>
                    <DealPrice deal={deal} />
                    <time className={styles.history__muted} dateTime={new Date(deal.at * 1000).toISOString()} title={dateFormat.format(new Date(deal.at * 1000))}>
                      {toRelativeTime(deal.at)}
                    </time>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {listed.length > shown && (
            <button type="button" className={styles.history__more} onClick={() => setShown((count) => count + DEALS_PAGE)}>
              Show more
            </button>
          )}
        </section>
      )}
    </div>
  )
}
