'use client'

/**
 * @file components/island/IslandPriceChart.jsx
 * @description Island prices over time, in USD: one line per tier through its priced deals (first
 * sales from Hup and sales between players), each tier's first price drawn across it, a hover card
 * per deal, and a legend when both tiers show. Shared by the real estate dialog's side panel
 * (IslandMarket) and its History tab (IslandHistory); the History tab's deal list is its table view.
 */

import { useMemo, useState } from 'react'
import clsx from 'clsx'
import { formatEther } from 'viem'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PLOT_TIERS, findPlot } from '@/config/islandPlots'
import styles from './IslandPriceChart.module.scss'

const DAY_MS = 24 * 60 * 60 * 1000
// The tiers in a fixed order, so each keeps its colour whatever is shown
export const TIER_ORDER = ['lagoon', 'reef']
export const KIND_LABEL = { first: 'First sale', sale: 'Sold', gift: 'Transfer' }

const usdFormat = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
const usdAxisFormat = new Intl.NumberFormat('en', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 })
const lyxFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 4 })
const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

const lyx = (wei) => `${lyxFormat.format(Number(formatEther(BigInt(wei ?? 0))))} LYX`
const islandName = (plot, names) => names?.get(plot) || `Island #${plot}`

/** The chart's hover card for one deal. */
function DealTip({ active, payload, names }) {
  const deal = active ? payload?.[0]?.payload : null
  if (!deal) return null
  return (
    <div className={styles.chart__tip}>
      <strong>{islandName(deal.plot, names)}</strong>
      <span className={styles.chart__muted}>
        {KIND_LABEL[deal.kind]} · {dateFormat.format(new Date(deal.at * 1000))}
      </span>
      <span>
        <strong>{deal.kind === 'sale' ? lyx(deal.priceWei) : usdFormat.format(deal.priceUsd)}</strong>
        {deal.kind === 'sale' && <span className={styles.chart__muted}>≈ {usdFormat.format(deal.priceUsd)}</span>}
      </span>
    </div>
  )
}

/** A tier's colour dot, as the chart draws it. */
export function TierSwatch({ tier }) {
  return <span className={clsx(styles.chart__swatch, styles[`chart__swatch--${tier}`])} aria-hidden="true" />
}

/**
 * @param {{ history: { deals: object[], tiers: object }, plot?: number|null, names: Map<number, string>, height?: number, title?: string }} props
 * `history` is the history route's answer; `plot` narrows the lines to that island's tier.
 */
export default function IslandPriceChart({ history, plot = null, names, height = 190, title = 'Price over time, in USD' }) {
  // When the chart first drew: its span while there are no deals to span
  const [openedAt] = useState(() => Date.now())
  const deals = useMemo(() => history?.deals ?? [], [history])
  // The tiers this view covers: one island's own, or both
  const tiers = useMemo(() => {
    if (!history) return []
    if (plot) {
      const own = findPlot(plot)?.tier
      return own && history.tiers[own] ? [own] : []
    }
    return TIER_ORDER.filter((tier) => history.tiers[tier])
  }, [history, plot])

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
  // A day either side of the deals (the month before it opened when there are none), so a lone deal sits inside
  const domain = useMemo(() => {
    const times = series.flatMap((line) => line.points.map((point) => point.t))
    if (!times.length) return [openedAt - 30 * DAY_MS, openedAt]
    return [Math.min(...times) - DAY_MS, Math.max(...times) + DAY_MS]
  }, [series, openedAt])

  if (!history) return null

  // No priced deal yet: say so where the lines would be, instead of an empty grid
  if (series.every((line) => !line.points.length)) {
    return (
      <figure className={styles.chart}>
        <figcaption className={styles.chart__caption}>
          <span>{title}</span>
        </figcaption>
        <p className={styles.chart__empty}>
          No deals yet. The first sale sets the price.
        </p>
      </figure>
    )
  }

  return (
    <figure className={styles.chart}>
      <figcaption className={styles.chart__caption}>
        <span>{title}</span>
        {series.length > 1 && (
          <span className={styles.chart__legend}>
            {series.map((line) => (
              <span key={line.tier} className={styles['chart__legend-item']}>
                <TierSwatch tier={line.tier} />
                {line.name}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      <ResponsiveContainer width="100%" height={height}>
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
              y={history.tiers[line.tier].firstPriceUsd}
              stroke={`var(--deal-${line.tier})`}
              strokeDasharray="4 4"
              strokeOpacity={0.7}
              ifOverflow="extendDomain"
              label={{ value: `${line.name.split(' ')[0]} first ${usdFormat.format(history.tiers[line.tier].firstPriceUsd)}`, position: 'insideTopLeft', fill: 'var(--text-muted)', fontSize: 10 }}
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
  )
}
