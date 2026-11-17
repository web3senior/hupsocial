'use client'

import { useEffect, useRef, useState } from 'react'
import CoinLogo from './CoinLogo'
import styles from './UpDownChart.module.scss'

const usdWhole = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const usdFine = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 4 })
const usdTiny = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumSignificantDigits: 5 })
const usdRound = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

/**
 * Dollars with as many decimals as a 5 minute move needs: cents for BTC, more for DOGE or XRP.
 * @param {number} value
 * @param {number} [reference=value] The price whose scale picks the precision, so a $85 move on
 *   BTC reads in cents like BTC itself.
 */
export const formatUsd = (value, reference = value) => {
  const size = Math.abs(reference)
  if (size >= 100) return usdWhole.format(value)
  if (size >= 1) return usdFine.format(value)
  return usdTiny.format(value)
}

// The price axis reads at a glance: whole dollars for a four or five digit coin, finer below
const formatAxisPrice = (value) => (Math.abs(value) >= 1000 ? usdRound.format(value) : formatUsd(value))

// The canvas works in UTC seconds; the axis reads in the viewer's own clock, like the header
const minuteTick = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const secondTick = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit', hourCycle: 'h12' })
const hoverTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' })
// Ticks on the minute keep "6:45 PM"; the ones between drop the day period ("6:44:30") so
// neighbours never run into each other. Lightweight Charts passes TickMarkType 4 for seconds.
const SECONDS_TICK = 4
const formatTick = (time, tickType) => {
  const date = new Date(Number(time) * 1000)
  if (tickType !== SECONDS_TICK) return minuteTick.format(date)
  return secondTick
    .formatToParts(date)
    .filter((part) => part.type !== 'dayPeriod')
    .map((part) => part.value)
    .join('')
    .trim()
}

const CANDLE_S = 60
// A new price glides in over about one sampling interval, so the line keeps moving between ticks
const GLIDE_MS = 1_800
const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2)

// The canvas can't read CSS variables, so the theme's colours are resolved from the stage element
const readColors = (element) => {
  const style = getComputedStyle(element)
  const token = (name, fallback) => style.getPropertyValue(name).trim() || fallback
  return {
    up: token('--updown-chart-up', '#16a34a'),
    down: token('--updown-chart-down', '#dc2626'),
    ink: token('--updown-chart-ink', '#9ca3af'),
    grid: token('--updown-chart-grid', '#f0f1f3'),
    cross: token('--updown-chart-cross', '#c4c8cf'),
    font: getComputedStyle(document.body).fontFamily,
  }
}

// "#F7931A" -> "rgba(247,147,26,a)"
const fade = (hex, alpha) => {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  return match ? `rgba(${parseInt(match[1], 16)},${parseInt(match[2], 16)},${parseInt(match[3], 16)},${alpha})` : hex
}

/** [ms, price] samples -> strictly increasing { time (s), value } points. */
const toLine = (points) => {
  const data = []
  let lastTime = -1
  for (const [at, value] of points) {
    const time = Math.floor(at / 1000)
    if (time <= lastTime) continue
    data.push({ time, value })
    lastTime = time
  }
  return data
}

/** [ms, price] samples -> one-minute OHLC candles. */
const toCandles = (points) => {
  const candles = []
  for (const [at, value] of points) {
    const time = Math.floor(at / 1000 / CANDLE_S) * CANDLE_S
    const last = candles[candles.length - 1]
    if (last && last.time === time) {
      last.high = Math.max(last.high, value)
      last.low = Math.min(last.low, value)
      last.close = value
    } else {
      candles.push({ time, open: value, high: value, low: value, close: value })
    }
  }
  return candles
}

/**
 * A round's price against its price to beat, drawn by TradingView's Lightweight Charts.
 * `line` is the round as a smooth line in the coin's own colour over a faint fill, its latest
 * point marked with a pulsing dot; hovering shows a thin guide and the price at that moment.
 * `candles` is the last hour in one-minute candles, green and red. Both mark the price to beat
 * as a dashed target line.
 * @param {{
 *   points: Array<[number, number]>,
 *   target: number|null,
 *   symbol: string,
 *   color: string,
 *   type?: 'line'|'candles',
 *   lineFrom?: number,
 *   lineTo?: number,
 * }} props points are [unix ms, usd]; color is the coin's brand hex; lineFrom/lineTo (unix ms)
 *   bound the line view
 */
export default function UpDownChart({ points, target, symbol, color, type = 'line', lineFrom = 0, lineTo = Infinity }) {
  const stageRef = useRef(null)
  const chartRef = useRef(null)
  const lineRef = useRef(null)
  const candleRef = useRef(null)
  const targetLineRef = useRef(null)
  const libRef = useRef(null)
  // What the line last drew, so a tick that only adds points can extend it instead of redrawing
  const drawnRef = useRef(null)
  // The glide in progress: its frame, and how to jump it to the end when the next tick lands
  const glideRef = useRef(null)
  const [ready, setReady] = useState(false)
  const [hover, setHover] = useState(null)

  const linePoints = points.filter(([at]) => at >= lineFrom && at <= lineTo)
  const empty = type === 'line' ? !linePoints.length : !points.length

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
        layout: { background: { color: 'transparent' }, textColor: colors.ink, fontFamily: colors.font, fontSize: 12, attributionLogo: false },
        grid: { vertLines: { visible: false }, horzLines: { color: colors.grid } },
        rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.18, bottom: 0.08 } },
        timeScale: { borderVisible: false, timeVisible: true, secondsVisible: true, tickMarkFormatter: formatTick },
        // A thin vertical guide only; the price at that moment shows in the label above the chart
        crosshair: {
          mode: lib.CrosshairMode.Magnet,
          vertLine: { color: colors.cross, width: 1, style: lib.LineStyle.Solid, labelVisible: false },
          horzLine: { visible: false, labelVisible: false },
        },
        handleScroll: false,
        handleScale: false,
        localization: { priceFormatter: formatAxisPrice },
      })
      lineRef.current = chart.addSeries(lib.AreaSeries, {
        lineWidth: 2,
        lineType: lib.LineType.Curved,
        priceLineVisible: false,
        lastValueVisible: false,
        lastPriceAnimation: lib.LastPriceAnimationMode.Continuous,
        crosshairMarkerRadius: 5,
        crosshairMarkerBorderWidth: 0,
      })
      candleRef.current = chart.addSeries(lib.CandlestickSeries, {
        upColor: colors.up,
        downColor: colors.down,
        borderVisible: false,
        wickUpColor: colors.up,
        wickDownColor: colors.down,
        priceLineVisible: false,
        lastValueVisible: false,
        visible: false,
      })
      chartRef.current = chart

      chart.subscribeCrosshairMove((param) => {
        if (!param.point || param.time === undefined) {
          setHover(null)
          return
        }
        const series = candleRef.current?.options().visible ? candleRef.current : lineRef.current
        const datum = param.seriesData.get(series)
        const price = datum?.value ?? datum?.close
        if (price === undefined) {
          setHover(null)
          return
        }
        setHover({ x: param.point.x, price, time: Number(param.time) })
      })
      setReady(true)

      observer = new MutationObserver(() => {
        const next = readColors(element)
        chart.applyOptions({
          layout: { textColor: next.ink },
          grid: { horzLines: { color: next.grid } },
          crosshair: { vertLine: { color: next.cross } },
        })
        candleRef.current?.applyOptions({ upColor: next.up, downColor: next.down, wickUpColor: next.up, wickDownColor: next.down })
        element.dispatchEvent(new Event('updown-chart-retheme'))
      })
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
    })
    return () => {
      disposed = true
      observer?.disconnect()
      if (glideRef.current) cancelAnimationFrame(glideRef.current.frame)
      glideRef.current = null
      drawnRef.current = null
      chartRef.current?.remove()
      chartRef.current = null
      lineRef.current = null
      candleRef.current = null
      targetLineRef.current = null
    }
  }, [])

  // Series choice, colours and the target line: only when one of those changes, never per tick
  useEffect(() => {
    const line = lineRef.current
    const candles = candleRef.current
    const element = stageRef.current
    const lib = libRef.current
    if (!ready || !line || !candles || !element || !lib) return undefined

    const active = type === 'candles' ? candles : line
    const idle = type === 'candles' ? line : candles
    idle.applyOptions({ visible: false })
    active.applyOptions({ visible: true })

    const paint = () => {
      const colors = readColors(element)
      line.applyOptions({ lineColor: color, topColor: fade(color, 0.12), bottomColor: fade(color, 0), crosshairMarkerBackgroundColor: color })
      if (targetLineRef.current) {
        targetLineRef.current.series.removePriceLine(targetLineRef.current.line)
        targetLineRef.current = null
      }
      if (target !== null) {
        targetLineRef.current = {
          series: active,
          line: active.createPriceLine({
            price: target,
            color: fade(color, 0.7),
            lineWidth: 1,
            lineStyle: lib.LineStyle.Dashed,
            axisLabelVisible: true,
            axisLabelColor: colors.ink,
            axisLabelTextColor: '#ffffff',
            title: 'Target',
          }),
        }
      }
    }
    paint()
    chartRef.current?.timeScale().applyOptions({ secondsVisible: type === 'line' })

    element.addEventListener('updown-chart-retheme', paint)
    return () => element.removeEventListener('updown-chart-retheme', paint)
  }, [ready, target, type, color])

  // Data. A tick that only adds prices to the end of the line glides the newest one in from the last
  // price; anything else (another round, the candles, a gap) redraws the series outright.
  useEffect(() => {
    const line = lineRef.current
    const candles = candleRef.current
    if (!ready || !line || !candles) return

    // Whatever was gliding lands where it was heading before anything else is drawn
    if (glideRef.current) {
      cancelAnimationFrame(glideRef.current.frame)
      glideRef.current.finish()
      glideRef.current = null
    }

    if (type === 'candles') {
      line.setData([])
      candles.setData(toCandles(points))
      drawnRef.current = null
      chartRef.current?.timeScale().fitContent()
      return
    }

    const data = toLine(linePoints)
    const drawn = drawnRef.current
    const lastDrawn = drawn?.data[drawn.data.length - 1]
    const from = lastDrawn ? data.findIndex((point) => point.time === lastDrawn.time) : -1
    const added = from >= 0 ? data.slice(from + 1) : null
    const appendOnly = drawn && drawn.lineFrom === lineFrom && drawn.lineTo === lineTo && added && added.length > 0 && added.length <= 5
    drawnRef.current = { data, lineFrom, lineTo }

    if (!appendOnly) {
      candles.setData([])
      line.setData(data)
      chartRef.current?.timeScale().fitContent()
      return
    }

    // Earlier new points go straight in; the newest rises from the last drawn price to its own
    for (const point of added.slice(0, -1)) line.update(point)
    const end = added[added.length - 1]
    const start = added.length > 1 ? added[added.length - 2].value : lastDrawn.value
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const finish = () => {
      line.update(end)
      chartRef.current?.timeScale().fitContent()
    }
    if (reduced) {
      finish()
      return
    }
    const began = performance.now()
    line.update({ time: end.time, value: start })
    chartRef.current?.timeScale().fitContent()
    const step = (nowMs) => {
      const t = Math.min(1, (nowMs - began) / GLIDE_MS)
      line.update({ time: end.time, value: start + (end.value - start) * easeInOut(t) })
      if (t < 1) glideRef.current.frame = requestAnimationFrame(step)
      else glideRef.current = null
    }
    glideRef.current = { frame: requestAnimationFrame(step), finish }
    // linePoints derives from points/lineFrom/lineTo, all listed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, points, type, lineFrom, lineTo])

  return (
    <div className={styles.chart} style={{ '--coin-color': color }}>
      <div ref={stageRef} className={styles.chart__stage} />
      {hover && (
        <div className={styles.chart__hover} style={{ left: hover.x }} aria-hidden="true">
          <span className={styles.chart__hoverPrice}>
            <CoinLogo symbol={symbol} size={18} />
            {formatUsd(hover.price)}
          </span>
          <span className={styles.chart__hoverTime}>{hoverTime.format(new Date(hover.time * 1000))}</span>
        </div>
      )}
      {empty && <p className={styles.chart__empty}>Waiting for prices…</p>}
    </div>
  )
}
