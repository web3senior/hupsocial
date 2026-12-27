'use client'

import clsx from 'clsx'
import { ArrowDownIcon, ArrowUpIcon } from '@phosphor-icons/react'
import Sparkline from '@/components/ui/Sparkline'
import { changeFrom } from '@/lib/insights/insightsMath'
import { formatNumber, formatPercent, formatShort } from './format'
import { METRICS } from './metrics'
import styles from './MetricTiles.module.scss'

const SPARK_POINTS = 12
const ARROWS = { up: ArrowUpIcon, down: ArrowDownIcon }

/**
 * A dozen points of a series, for the tile's little line. Daily counts are averaged, since bars
 * of two and three days would zigzag if they were summed; a running total keeps its last value.
 */
function sparkPoints(series, isTotal) {
  const values = series.filter((value) => value !== null)
  if (values.length <= SPARK_POINTS) return values

  return Array.from({ length: SPARK_POINTS }, (_, index) => {
    const slice = values.slice(Math.floor((index * values.length) / SPARK_POINTS), Math.floor(((index + 1) * values.length) / SPARK_POINTS))
    return isTotal ? slice.at(-1) : slice.reduce((sum, value) => sum + value, 0) / slice.length
  })
}

/**
 * How a number moved, short for the tile and in full for a screen reader. Followers are a running
 * total, so theirs is the change inside the period; the rest are set against the period before.
 */
function describeChange(metric, data, period) {
  if (metric.key === 'followers') {
    if (data.change === 0) return { direction: 'same', short: 'No change', long: `no change in ${period}` }
    const direction = data.change > 0 ? 'up' : 'down'
    const amount = formatNumber(Math.abs(data.change))
    return { direction, short: amount, long: `${direction} ${amount} in ${period}` }
  }

  const { direction, difference, percent } = changeFrom(data.previous, data.total)
  if (direction === 'same') return data.total === 0 ? null : { direction, short: 'No change', long: `the same as the ${period} before` }
  if (data.previous === 0) return { direction, short: 'from 0', long: `up from 0 in the ${period} before` }

  const times = data.total / data.previous
  // "4,900%" is harder to picture than "50×"
  const amount = percent === null ? formatNumber(Math.abs(difference)) : percent >= 10 ? `${formatShort(Math.round(times))}×` : formatPercent(Math.abs(percent))
  return { direction, short: amount, long: `${direction} ${amount} on the ${period} before` }
}

/**
 * The six totals. Each is a button, and the pressed one is what the rest of the page is about.
 * @param {Object} props
 * @param {Object} props.metrics The API's metrics, by key.
 * @param {string} props.period How long the period is, as "30 days".
 * @param {string} props.selected The pressed metric's key.
 * @param {Function} props.onSelect Called with a metric's key.
 */
export default function MetricTiles({ metrics, period, selected, onSelect }) {
  return (
    <div className={styles.tiles} role="group" aria-label="Choose a number to look into">
      {METRICS.map((metric) => {
        const data = metrics[metric.key]
        const change = describeChange(metric, data, period)
        const Arrow = ARROWS[change?.direction]
        const isSelected = metric.key === selected

        return (
          <button
            key={metric.key}
            type="button"
            aria-pressed={isSelected}
            aria-label={[metric.label, formatNumber(data.total), change?.long].filter(Boolean).join(', ')}
            className={clsx(styles.tiles__tile, isSelected && styles['tiles__tile--selected'])}
            style={{ '--metric': metric.color }}
            onClick={() => onSelect(metric.key)}
          >
            <span className={styles.tiles__top}>
              <span className={styles.tiles__badge} aria-hidden="true">
                <metric.Icon size={18} weight="fill" />
              </span>
              <Sparkline
                className={styles.tiles__spark}
                values={sparkPoints(data.series, metric.key === 'followers')}
                from={metric.gradient[0]}
                to={metric.gradient[1]}
              />
            </span>

            <span className={styles.tiles__label}>{metric.label}</span>

            <span className={styles.tiles__bottom}>
              <span className={styles.tiles__value}>{formatShort(data.total)}</span>
              {change && (
                <span className={clsx(styles.tiles__change, styles[`tiles__change--${change.direction}`])}>
                  {Arrow && <Arrow size={12} weight="bold" aria-hidden="true" />}
                  {change.short}
                </span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}
