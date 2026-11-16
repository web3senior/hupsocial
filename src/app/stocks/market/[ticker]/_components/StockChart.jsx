'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { Spinner } from '@/components/Loading'
import styles from './StockChart.module.scss'

const RANGES = [
  { value: '1W', label: '1W', title: 'One week, 4-hour points' },
  { value: '1M', label: '1M', title: 'One month, daily' },
  { value: '3M', label: '3M', title: 'Three months, daily' },
  { value: '1Y', label: '1Y', title: 'One year, daily' },
]
const RANGE_WORDS = { '1W': 'this week', '1M': 'in a month', '3M': 'in 3 months', '1Y': 'in a year' }
const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' })
const EMPTY = []

const fetchPoints = async (url) => {
  const response = await fetch(url)
  const json = await response.json().catch(() => null)
  if (!response.ok || !json?.success) throw new Error(json?.error || 'Chart unavailable')
  return json.data.points
}

// The canvas can't read CSS variables, so the theme's colours are resolved from the stage element:
// at creation, and again whenever the app's theme changes
const readColors = (element) => {
  const style = getComputedStyle(element)
  const token = (name, fallback) => style.getPropertyValue(name).trim() || fallback
  return {
    up: token('--stock-chart-up', '#16a34a'),
    down: token('--stock-chart-down', '#dc2626'),
    ink: token('--stock-chart-ink', '#888888'),
    grid: token('--stock-chart-grid', '#e5e7eb'),
  }
}

// "#16a34a" -> "rgba(22,163,74,a)", for the area's fade
const fade = (hex, alpha) => {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  return match ? `rgba(${parseInt(match[1], 16)},${parseInt(match[2], 16)},${parseInt(match[3], 16)},${alpha})` : hex
}

/**
 * A stock token's price, drawn by TradingView's Lightweight Charts like the launchpad's: an area in
 * the range's trend colour, price and time axes, a crosshair, drag and zoom. Ranges from a week (4-hour
 * points, the finest DefiLlama has for these tokens) to a year. The page's month of daily closes is
 * the first range, so it shows at once; the others are fetched when picked.
 * @param {{ticker: string, issuer: string, initialPoints: {at: number, price: number}[], label: string}} props
 */
export default function StockChart({ ticker, issuer, initialPoints, label }) {
  const [range, setRange] = useState('1M')
  const { data: fetched, isLoading } = useSWR(
    range === '1M' ? null : `/api/v1/stocks/market/${encodeURIComponent(ticker)}/chart?issuer=${issuer}&range=${range}`,
    fetchPoints,
    {
      revalidateOnFocus: false,
      keepPreviousData: true,
    }
  )
  // One array per change of data, not per render: the chart resets its view when this changes
  const points = useMemo(() => (range === '1M' ? initialPoints : (fetched ?? EMPTY)), [range, initialPoints, fetched])

  const stageRef = useRef(null)
  const chartRef = useRef(null)
  const seriesRef = useRef(null)
  const libRef = useRef(null)
  const [ready, setReady] = useState(false)

  const first = points[0]
  const last = points[points.length - 1]
  const change = first && last ? (last.price - first.price) / first.price : 0
  const up = change >= 0

  // The chart itself: created once, themed, and torn down with the page
  useEffect(() => {
    const element = stageRef.current
    if (!element) return undefined
    let disposed = false
    let observer = null
    import('lightweight-charts').then((lib) => {
      if (disposed) return
      libRef.current = lib
      const colors = readColors(element)
      const chart = lib.createChart(element, {
        autoSize: true,
        layout: { background: { color: 'transparent' }, textColor: colors.ink, attributionLogo: false },
        grid: { vertLines: { visible: false }, horzLines: { color: colors.grid } },
        rightPriceScale: { borderVisible: false },
        timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false },
        crosshair: {
          mode: lib.CrosshairMode.Magnet,
          vertLine: { color: colors.ink, style: lib.LineStyle.Dotted, labelBackgroundColor: colors.ink },
          horzLine: { color: colors.ink, style: lib.LineStyle.Dotted, labelBackgroundColor: colors.ink },
        },
        localization: { priceFormatter: (price) => usd.format(price) },
      })
      const series = chart.addSeries(lib.AreaSeries, { lineWidth: 2, priceLineVisible: false, lastValueVisible: true })
      chartRef.current = chart
      seriesRef.current = series
      setReady(true)

      // Retheme when the app's theme flips (the root's data-theme or class)
      observer = new MutationObserver(() => {
        const next = readColors(element)
        chart.applyOptions({ layout: { textColor: next.ink }, grid: { horzLines: { color: next.grid } } })
        element.dispatchEvent(new Event('stock-chart-retheme'))
      })
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
    })
    return () => {
      disposed = true
      observer?.disconnect()
      chartRef.current?.remove()
      chartRef.current = null
      seriesRef.current = null
    }
  }, [])

  // The data and its colour: the trend of the range shown, up green and down red
  useEffect(() => {
    const series = seriesRef.current
    const element = stageRef.current
    if (!ready || !series || !element) return undefined
    const paint = () => {
      const colors = readColors(element)
      const line = up ? colors.up : colors.down
      series.applyOptions({ lineColor: line, topColor: fade(line, 0.28), bottomColor: fade(line, 0.02) })
    }
    // Lightweight Charts wants seconds, strictly increasing
    const seen = new Set()
    const data = points
      .map((point) => ({ time: Math.floor(point.at / 1000), value: point.price }))
      .filter((point) => (seen.has(point.time) ? false : seen.add(point.time)))
      .sort((a, b) => a.time - b.time)
    series.setData(data)
    paint()
    chartRef.current?.timeScale().fitContent()
    element.addEventListener('stock-chart-retheme', paint)
    return () => element.removeEventListener('stock-chart-retheme', paint)
  }, [ready, points, up])

  return (
    <figure className={clsx(styles.chart, up ? styles['chart--up'] : styles['chart--down'])}>
      <figcaption className={styles.chart__caption}>
        <span className={styles.chart__label}>{label}</span>
        {first && last && (
          <span className={styles.chart__change}>
            {up ? '▲' : '▼'} {Math.abs(change * 100).toFixed(1)}% {RANGE_WORDS[range]}
          </span>
        )}
        <SegmentedControl options={RANGES} value={range} onChange={setRange} label="Chart range" />
      </figcaption>
      <div className={styles.chart__frame}>
        <div
          ref={stageRef}
          className={styles.chart__stage}
          role="img"
          aria-label={
            first && last
              ? `${label}: ${usd.format(first.price)} to ${usd.format(last.price)}, ${up ? 'up' : 'down'} ${Math.abs(change * 100).toFixed(1)}% ${RANGE_WORDS[range]}`
              : label
          }
        />
        {points.length < 2 && !isLoading && <p className={styles.chart__empty}>No price history for this range yet.</p>}
        {isLoading && range !== '1M' && !fetched && (
          <span className={styles.chart__loading}>
            <Spinner size={18} label="Loading chart" />
          </span>
        )}
      </div>
    </figure>
  )
}
