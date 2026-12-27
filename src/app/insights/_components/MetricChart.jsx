'use client'

import { useMemo } from 'react'
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChartBarIcon, TableIcon } from '@phosphor-icons/react'
import EmptyState from '@/components/ui/EmptyState'
import SegmentedControl from '@/components/ui/SegmentedControl'
import useStoredChoice from '@/hooks/useStoredChoice'
import { countOf, formatAverage, formatBucket, formatDatedDay, formatDay, formatNumber, formatShort, formatSpan } from './format'
import Panel from './Panel'
import styles from './MetricChart.module.scss'

const HEIGHT = 220
const TICK = { fill: 'var(--text-muted)', fontSize: 11 }
const VIEWS = [
  { value: 'chart', label: 'Chart', icon: ChartBarIcon },
  { value: 'table', label: 'Table', icon: TableIcon },
]

/** What one bar stands for: the number first, then when, then the same day of the period before if that had any. */
function ChartTip({ active, payload, metric, before }) {
  const row = active ? payload?.[0]?.payload : null
  if (!row || row.value === null) return null

  return (
    <div className={styles.chart__tip} role="status" aria-live="assertive">
      <strong>{countOf(metric, row.value)}</strong>
      <span>{formatBucket(row)}</span>
      {before && row.before !== null && (
        <span>
          {before}: {formatNumber(row.before)}
        </span>
      )}
    </div>
  )
}

/** The follower line ends on a dot: that point is the number on the tile. */
const EndDot = ({ cx, cy, index, last }) => (index === last ? <circle cx={cx} cy={cy} r={4.5} className={styles.chart__end} /> : null)

/** Opens with a word, since a sentence that opens with a number is reordered on a right-to-left page. */
const beforeName = (period) => `The ${period} before`

/** The two or three numbers worth reading off the chart, so nobody has to. */
function readFacts(metric, data, rows, { step, period }) {
  if (metric.key === 'followers') {
    return [
      ['New', formatNumber(data.gained)],
      ['Left', formatNumber(data.lost)],
      ['At the start', data.known_from ? null : formatNumber(data.total - data.change)],
    ].filter(([, value]) => value !== null)
  }

  const best = rows.reduce((top, row) => (row.value > top.value ? row : top), rows[0])
  return [
    [step === 1 ? 'Best day' : 'Best week', data.total ? `${formatBucket(best)} · ${formatNumber(best.value)}` : null],
    [step === 1 ? 'Average a day' : 'Average a week', data.total ? formatAverage(data.total / rows.length) : null],
    [beforeName(period), formatNumber(data.previous)],
  ].filter(([, value]) => value !== null)
}

/**
 * The picked number over the period. Daily counts are bars with the period before as a quiet
 * line behind them; followers are a running total, so they are a line that need not start at 0.
 * @param {Object} props
 * @param {Object} props.metric From METRICS.
 * @param {Object} props.data That metric's numbers from the API.
 * @param {Array} props.buckets What each bar covers, `{ start, end }`.
 * @param {number} props.step How many days one bar covers.
 * @param {string} props.period How long all of them are, as "30 days".
 */
export default function MetricChart({ metric, data, buckets, step, period }) {
  const [view, setView] = useStoredChoice('insights-view', ['chart', 'table'])
  const isTotal = metric.key === 'followers'
  const title = isTotal ? metric.label : `${metric.label} per ${step === 1 ? 'day' : 'week'}`
  const before = beforeName(period)
  const hasBefore = !isTotal && data.previous > 0

  const rows = useMemo(
    () => buckets.map((bucket, index) => ({ ...bucket, value: data.series[index], before: data.previous_series?.[index] ?? null })),
    [buckets, data],
  )

  const isEmpty = isTotal ? data.total === 0 && data.change === 0 : data.total === 0 && data.previous === 0
  const facts = isEmpty ? [] : readFacts(metric, data, rows, { step, period })

  return (
    <Panel
      title={title}
      hintLabel={metric.label}
      hint={metric.hint}
      intro={formatSpan(buckets[0].start, buckets.at(-1).end)}
      action={isEmpty ? null : <SegmentedControl options={VIEWS} value={view} onChange={setView} label="Show as" size="sm" iconOnly />}
      style={{ '--metric': metric.color }}
    >
      {isEmpty ? (
        <EmptyState align="center" className={styles.chart__empty}>
          {isTotal ? 'Nobody follows you yet.' : `No ${metric.many} in the last ${period}.`}
        </EmptyState>
      ) : view === 'table' ? (
        <div className={styles.chart__scroll} role="region" aria-label={`${metric.label} as a table`} tabIndex={0}>
          <table className={styles.chart__table}>
            <thead>
              <tr>
                <th scope="col">{step === 1 ? 'Day' : 'Week'}</th>
                <th scope="col">{metric.label}</th>
                {!isTotal && <th scope="col">{before}</th>}
              </tr>
            </thead>
            <tbody>
              {[...rows].reverse().map((row) => (
                <tr key={row.start}>
                  <th scope="row">{formatBucket(row)}</th>
                  <td>{row.value === null ? '–' : formatNumber(row.value)}</td>
                  {!isTotal && <td>{formatNumber(row.before)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {/* Time runs left to right in every language, and the axis text is placed to match */}
          <div className={styles.chart__plot} dir="ltr">
            <ResponsiveContainer width="100%" height={HEIGHT}>
              <ComposedChart data={rows} margin={{ top: 10, right: isTotal ? 10 : 2, left: 0, bottom: 0 }} barCategoryGap="18%" aria-label={title}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis
                  dataKey="start"
                  tickFormatter={formatDay}
                  tick={TICK}
                  axisLine={{ stroke: 'var(--border)' }}
                  tickLine={false}
                  minTickGap={28}
                  scale={isTotal ? 'point' : 'auto'}
                />
                <YAxis
                  // A few new followers on top of thousands would read "3.5K" on every line
                  tickFormatter={isTotal ? formatNumber : formatShort}
                  tick={TICK}
                  axisLine={false}
                  tickLine={false}
                  width={isTotal ? 'auto' : 34}
                  allowDecimals={false}
                  domain={[isTotal ? 'auto' : 0, 'auto']}
                  tickCount={4}
                />
                <Tooltip
                  content={<ChartTip metric={metric} before={hasBefore ? before : null} />}
                  cursor={isTotal ? { stroke: 'var(--border)' } : { fill: 'var(--border)', fillOpacity: 0.5 }}
                  isAnimationActive={false}
                />
                {isTotal ? (
                  <Line
                    dataKey="value"
                    stroke="var(--metric)"
                    strokeWidth={2}
                    type="monotone"
                    dot={<EndDot last={rows.length - 1} />}
                    activeDot={{ r: 4.5, className: styles.chart__end }}
                    animationDuration={350}
                  />
                ) : (
                  <Bar dataKey="value" fill="var(--metric)" radius={[4, 4, 0, 0]} maxBarSize={24} animationDuration={350} />
                )}
                {hasBefore && (
                  <Line dataKey="before" stroke="var(--text-muted)" strokeWidth={2} strokeOpacity={0.7} type="monotone" dot={false} activeDot={false} animationDuration={350} />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {hasBefore && (
            <ul className={styles.chart__legend}>
              <li className={styles.chart__key}>Last {period}</li>
              <li className={`${styles.chart__key} ${styles['chart__key--before']}`}>{before}</li>
            </ul>
          )}
        </>
      )}

      {data.known_from && <p className={styles.chart__note}>Follower history starts on {formatDatedDay(data.known_from)}.</p>}

      {facts.length > 0 && (
        <dl className={styles.chart__facts}>
          {facts.map(([name, value]) => (
            <div key={name} className={styles.chart__fact}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </Panel>
  )
}
