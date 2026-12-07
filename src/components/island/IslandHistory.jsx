'use client'

/**
 * @file components/island/IslandHistory.jsx
 * @description The real estate dialog's History tab (IslandMarket): every deal islands have been
 * through, from each island's first sale by Hup ($25 for a Lagoon island, $15 for a Reef island) to
 * sales between players and gifts. A chart of prices over time in USD, one line per tier, with each
 * tier's first price drawn across it; each tier's first price, last sale and deal count; and the
 * deals themselves, newest first, which double as the chart's table view. Opened on one island
 * (`focus`), it can show that island alone or all of them.
 */

import { useMemo, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { formatEther } from 'viem'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import SegmentedControl from '@/components/ui/SegmentedControl'
import Profile from '@/components/Profile'
import { ContentSpinner } from '@/components/Loading'
import { PLOT_TIERS, findPlot } from '@/config/islandPlots'
import { toRelativeTime } from '@/lib/dateHelper'
import styles from './IslandHistory.module.scss'

// How many deals the list shows at first, and how many more each "Show more" adds
const DEALS_PAGE = 20
const DAY_MS = 24 * 60 * 60 * 1000
// The tiers in a fixed order, so each keeps its colour whatever is shown
const TIER_ORDER = ['lagoon', 'reef']
const KIND_LABEL = { first: 'First sale', sale: 'Sold', gift: 'Gift' }

const usdFormat = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const usdAxisFormat = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })
const lyxFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

const lyx = (wei) => `${lyxFormat.format(Number(formatEther(BigInt(wei ?? 0))))} LYX`
const islandName = (plot, names) => names?.get(plot) || `Island #${plot}`
const isHup = (address) => /^0x0{40}$/i.test(address ?? '')

const fetcher = async (url) => {
  const response = await fetch(url, { cache: 'no-store' })
  const result = await response.json()
  if (!result?.success) throw new Error(result?.error || 'Could not load the island history')
  return result.data
}

/** A deal's price as the list shows it: USD for a first sale, LYX (and its USD then) for a resale. */
function DealPrice({ deal }) {
  if (deal.kind === 'gift') return <span className={styles.history__muted}>Gift</span>
  if (deal.kind === 'first') return <strong>{deal.priceUsd === null ? '—' : usdFormat.format(deal.priceUsd)}</strong>
  return (
    <>
      <strong>{lyx(deal.priceWei)}</strong>
      {deal.priceUsd !== null && <span className={styles.history__muted}>≈ {usdFormat.format(deal.priceUsd)}</span>}
    </>
  )
}

/** The chart's hover card for one deal. */
function DealTip({ active, payload, names }) {
  const deal = active ? payload?.[0]?.payload : null
  if (!deal) return null
  return (
    <div className={styles.history__tip}>
      <strong>{islandName(deal.plot, names)}</strong>
      <span className={styles.history__muted}>
        {KIND_LABEL[deal.kind]} · {dateFormat.format(new Date(deal.at * 1000))}
      </span>
      <span>
        <DealPrice deal={deal} />
      </span>
    </div>
  )
}

/** @param {{ focus: number|null, names: Map<number, string> }} props */
export default function IslandHistory({ focus, names }) {
  const [scope, setScope] = useState(focus ? 'island' : 'all')
  const [shown, setShown] = useState(DEALS_PAGE)
  const plot = scope === 'island' && focus ? focus : null
  const { data, error } = useSWR(`/api/v1/islands/market/history${plot ? `?plot=${plot}` : ''}`, fetcher, { refreshInterval: 60_000 })

  // When the tab opened: the chart's span while there are no deals to span
  const [openedAt] = useState(() => Date.now())

  const deals = useMemo(() => data?.deals ?? [], [data])
  // The tiers this view covers: one island's own, or both
  const tiers = useMemo(() => {
    if (!data) return []
    if (plot) {
      const own = findPlot(plot)?.tier
      return own && data.tiers[own] ? [own] : []
    }
    return TIER_ORDER.filter((tier) => data.tiers[tier])
  }, [data, plot])

  // One line per tier through its priced deals, oldest first
  const series = useMemo(
    () =>
      tiers.map((tier) => ({
        tier,
        name: PLOT_TIERS[tier]?.name ?? tier,
        points: deals
          .filter((deal) => deal.tier === tier && deal.kind !== 'gift' && deal.priceUsd !== null)
          .map((deal) => ({ ...deal, t: deal.at * 1000, usd: deal.priceUsd }))
          .reverse(),
      })),
    [deals, tiers],
  )
  // A day either side of the deals (the month before the tab opened when there are none), so a lone deal sits inside
  const domain = useMemo(() => {
    const times = series.flatMap((line) => line.points.map((point) => point.t))
    if (!times.length) return [openedAt - 30 * DAY_MS, openedAt]
    return [Math.min(...times) - DAY_MS, Math.max(...times) + DAY_MS]
  }, [series, openedAt])

  const scopeControl = focus ? (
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
  ) : null

  if (error) return <p className={styles.history__empty}>{error.message}</p>
  if (!data) return <ContentSpinner />

  return (
    <div className={styles.history}>
      {scopeControl}

      <ul className={styles.history__stats}>
        {tiers.map((tier) => {
          const stat = data.tiers[tier]
          return (
            <li key={tier} className={styles.history__stat}>
              <span className={styles['history__stat-name']}>
                <span className={clsx(styles.history__swatch, styles[`history__swatch--${tier}`])} aria-hidden="true" />
                {stat.name}
              </span>
              <span className={styles.history__muted}>First price {usdFormat.format(stat.firstPriceUsd)}</span>
              <strong>{stat.lastUsd === null ? 'No sales yet' : `Last ${usdFormat.format(stat.lastUsd)}`}</strong>
              <span className={styles.history__muted}>
                {stat.sales} {stat.sales === 1 ? 'deal' : 'deals'}
                {stat.resales > 0 ? `, ${stat.resales} between players` : ''}
              </span>
            </li>
          )
        })}
      </ul>

      <figure className={styles.history__chart}>
        <figcaption className={styles.history__caption}>
          <span>Price over time, in USD</span>
          {series.length > 1 && (
            <span className={styles.history__legend}>
              {series.map((line) => (
                <span key={line.tier} className={styles['history__legend-item']}>
                  <span className={clsx(styles.history__swatch, styles[`history__swatch--${line.tier}`])} aria-hidden="true" />
                  {line.name}
                </span>
              ))}
            </span>
          )}
        </figcaption>
        <ResponsiveContainer width="100%" height={190}>
          <LineChart margin={{ top: 14, right: 12, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis
              type="number"
              dataKey="t"
              domain={domain}
              scale="time"
              allowDuplicatedCategory={false}
              tickFormatter={(t) => dayFormat.format(new Date(t))}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              axisLine={{ stroke: 'var(--border)' }}
              tickLine={false}
              minTickGap={28}
            />
            <YAxis
              type="number"
              dataKey="usd"
              domain={[0, 'auto']}
              tickFormatter={(value) => usdAxisFormat.format(value)}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={40}
            />
            {/* Where each tier started: its first price, drawn across */}
            {series.map((line) => (
              <ReferenceLine
                key={`first-${line.tier}`}
                y={data.tiers[line.tier].firstPriceUsd}
                stroke={`var(--deal-${line.tier})`}
                strokeDasharray="4 4"
                strokeOpacity={0.7}
                ifOverflow="extendDomain"
                label={{ value: `${line.name.split(' ')[0]} first ${usdFormat.format(data.tiers[line.tier].firstPriceUsd)}`, position: 'insideTopLeft', fill: 'var(--text-muted)', fontSize: 10 }}
              />
            ))}
            <Tooltip content={<DealTip names={names} />} shared={false} cursor={{ stroke: 'var(--border)' }} />
            {series.map((line) => (
              <Line
                key={line.tier}
                data={line.points}
                dataKey="usd"
                name={line.name}
                type="linear"
                stroke={`var(--deal-${line.tier})`}
                strokeWidth={2}
                dot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)', fill: `var(--deal-${line.tier})` }}
                activeDot={{ r: 6, strokeWidth: 2, stroke: 'var(--surface)' }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </figure>

      {deals.length === 0 ? (
        <p className={styles.history__empty}>
          No deals yet. Islands started at {usdFormat.format(PLOT_TIERS.lagoon.priceUsd)} for a Lagoon island and {usdFormat.format(PLOT_TIERS.reef.priceUsd)} for a Reef island.
        </p>
      ) : (
        <section className={styles.history__deals} aria-label="Past deals">
          <h3 className={styles.history__subtitle}>Past deals</h3>
          <ul className={styles.history__list}>
            {deals.slice(0, shown).map((deal, i) => (
              <li key={`${deal.plot}:${deal.at}:${i}`} className={styles.history__deal}>
                <div className={styles['history__deal-main']}>
                  <span className={styles['history__deal-title']}>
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
          {deals.length > shown && (
            <button type="button" className={styles.history__more} onClick={() => setShown((count) => count + DEALS_PAGE)}>
              Show more
            </button>
          )}
        </section>
      )}
    </div>
  )
}
