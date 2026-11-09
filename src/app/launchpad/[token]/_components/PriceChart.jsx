'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useRouter } from 'next/navigation'
import useSWR from 'swr'
import clsx from 'clsx'
import { ArrowCounterClockwiseIcon, CornersInIcon, CornersOutIcon } from '@phosphor-icons/react'
import { formatUnits } from 'viem'
import OptionPicker from '@/components/ui/OptionPicker'
import SegmentedControl from '@/components/ui/SegmentedControl'
import { LAUNCH_CHAINS } from '@/config/launchpadChains'
import { MAX_FOLLOW_TARGETS } from '@/config/socialGraph'
import { useEvmWallet } from '@/hooks/launchpad/useEvmWallet'
import { profileFetcher } from '@/hooks/useProfile'
import { formatTiny } from '@/lib/launchpad/format'
import { launchTotalSupply } from '@/lib/launchpad/protocol'
import { averagePrices, tradesOf } from '@/lib/launchpad/position'
import { profilePath } from '@/lib/username'
import { createTraderAvatarsPrimitive } from './traderAvatarsPrimitive'
import styles from './PriceChart.module.scss'
import { captureChartWindow, restoreChartWindow } from '@/lib/launchpad/chartViewport'
import { chartViewKey, readChartViews, writeChartViews } from '@/lib/launchpad/chartViewState'

// The coin's price chart, per chain: every chain is its own Uniswap v4 market, so the chart
// draws one market at a time, or lays every chain's price over the others to show the gap
// between them.

export const COMPARE = 'compare'
export const ALL = 'all'
const hoverTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const hoverTimeSeconds = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })

const METRICS = [
  { value: 'price', label: 'Price' },
  { value: 'mcap', label: 'Market cap' },
]

const INTERVALS = [
  { value: 1, label: '1S' },
  { value: 60, label: '1M' },
  { value: 300, label: '5M' },
  { value: 900, label: '15M' },
  { value: 3600, label: '1H' },
  { value: 14400, label: '4H' },
  { value: 86400, label: '1D' },
]

const PREFS_KEY = 'hup:coins-chart-prefs'
const PREFS_EVENT = 'hup:coins-chart-prefs'
// `view` is All, Compare or a chain key; the page checks a saved chain against the coin's own
const DEFAULT_PREFS = { metric: 'price', seconds: 300, view: 'all' }

const parsePrefs = (raw) => {
  try {
    const saved = JSON.parse(raw || 'null')
    return {
      metric: METRICS.some((entry) => entry.value === saved?.metric) ? saved.metric : DEFAULT_PREFS.metric,
      seconds: INTERVALS.some((entry) => entry.value === saved?.seconds) ? saved.seconds : DEFAULT_PREFS.seconds,
      view: typeof saved?.view === 'string' && saved.view ? saved.view : DEFAULT_PREFS.view,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

const readPrefsRaw = () => {
  try {
    return localStorage.getItem(PREFS_KEY)
  } catch {
    return null
  }
}

const subscribePrefs = (onChange) => {
  window.addEventListener('storage', onChange)
  window.addEventListener(PREFS_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onChange)
    window.removeEventListener(PREFS_EVENT, onChange)
  }
}

// Merged into what is saved, so changing one preference keeps the others
const writePrefs = (prefs) => {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...parsePrefs(readPrefsRaw()), ...prefs }))
  } catch {}
  window.dispatchEvent(new Event(PREFS_EVENT))
}

/** The chart view the viewer last picked, on any coin: All until they pick another. */
export function useSavedChartView() {
  const raw = useSyncExternalStore(subscribePrefs, readPrefsRaw, () => null)
  return parsePrefs(raw).view
}

export const saveChartView = (view) => writePrefs({ view })

const subscribeFullscreen = (onChange) => {
  document.addEventListener('fullscreenchange', onChange)
  return () => document.removeEventListener('fullscreenchange', onChange)
}

// The canvas cannot read CSS variables, so the panel's theme colours (PriceChart.module.scss
// __stage) are resolved here: at creation, and again whenever the platform theme changes
const readColors = (element) => {
  const style = getComputedStyle(element)
  const token = (name, fallback) => style.getPropertyValue(name).trim() || fallback
  return {
    up: token('--chart-candle-up', '#16a34a'),
    down: token('--chart-candle-down', '#dc2626'),
    muted: token('--chart-ink', '#888888'),
    grid: token('--chart-grid', '#e5e7eb'),
    entry: token('--chart-entry', '#3b82f6'),
    exit: token('--chart-exit', '#f59e0b'),
  }
}

// The chart's own colours, shared by its creation and every theme change
const themeOptions = (colors, lib) => ({
  layout: {
    background: { color: 'transparent' },
    textColor: colors.muted,
    panes: { separatorColor: colors.grid, separatorHoverColor: colors.grid, enableResize: false },
  },
  // Faint solid price levels only, as on a trading terminal: time is read from the axis, not a fence of verticals
  grid: { vertLines: { visible: false }, horzLines: { color: colors.grid, style: lib.LineStyle.Solid } },
  crosshair: {
    mode: lib.CrosshairMode.Normal,
    vertLine: { color: colors.muted, width: 1, style: lib.LineStyle.Dotted, labelBackgroundColor: colors.muted },
    horzLine: { color: colors.muted, width: 1, style: lib.LineStyle.Dotted, labelBackgroundColor: colors.muted },
  },
})

const withAlpha = (color, alpha) => (/^#[0-9a-fA-F]{6}$/.test(color) ? `${color}${alpha}` : color)

const PANE_SPLIT = [78, 22]

// The last price's dotted line: the axis ink, so only the candles carry colour
const ink = (colors) => withAlpha(colors.muted, 'b3')
// Thin candles with a clear gap between them, as on a trading terminal
const BAR_SPACING = 9
// The widest a candle may grow: a young coin with two candles fills the window from the right
// instead of stretching them into slabs, on fit, reset and a restored zoom alike
const MAX_BAR_SPACING = 28

// A flat stretch has no price range, and the axis would print one value on every line: give it
// at least a percent either side of the price, so a quiet chart reads as a level line
const keepPriceRange = (original) => {
  const info = original()
  if (!info?.priceRange) return info
  const { minValue, maxValue } = info.priceRange
  const mid = (minValue + maxValue) / 2
  if (!(mid > 0) || maxValue - minValue >= mid * 0.02) return info
  return { ...info, priceRange: { minValue: mid * 0.99, maxValue: mid * 1.01 } }
}

// Whether every candle fits on screen at the default width, leaving room to spare
const fitsAtTerminalWidth = (chart, bars) => bars * BAR_SPACING < chart.timeScale().width() * 0.8
// The terminal's resting view: default candle width, the latest candle at the right edge
const showFromRight = (chart) => {
  chart.timeScale().applyOptions({ barSpacing: BAR_SPACING })
  chart.timeScale().scrollToRealTime()
}
// A young coin's view: default candle width, the first candle near the left edge, so the chart
// fills in towards the right as it trades instead of hugging the price axis
const LEAD_BARS = 6
const showFromLeft = (chart) => {
  const visible = chart.timeScale().width() / BAR_SPACING
  chart.timeScale().setVisibleLogicalRange({ from: -LEAD_BARS, to: visible - LEAD_BARS })
}

// Faces on the chart: at most this many per candle, the rest folded into a "+N" badge
const FACES_PER_CANDLE = 4
const FACE_RADIUS = 10

/** Which of `traders` the viewer follows, in batches the follows route takes. */
const fetchFollowed = async (viewer, traders) => {
  const followed = new Set()
  for (let i = 0; i < traders.length; i += MAX_FOLLOW_TARGETS) {
    const targets = traders.slice(i, i + MAX_FOLLOW_TARGETS)
    const response = await fetch(`/api/v1/follows?viewer=${viewer}&targets=${targets.join(',')}`)
    const body = await response.json().catch(() => null)
    for (const address of body?.data?.following ?? []) followed.add(String(address).toLowerCase())
  }
  return [...followed]
}

const significant = new Map()
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 2 })

/** Keep small ETH prices in ordinary decimals so users can read the actual price. */
const formatValue = (value, digits = 5) => {
  if (!Number.isFinite(value)) return '—'
  if (Math.abs(value) >= 1000) return compact.format(value)
  const tiny = formatTiny(value, Math.min(digits, 4))
  if (tiny) return tiny
  let formatter = significant.get(digits)
  if (!formatter) {
    formatter = new Intl.NumberFormat('en', { notation: 'standard', maximumSignificantDigits: digits })
    significant.set(digits, formatter)
  }
  return formatter.format(value)
}

/**
 * OHLCV candles on a fixed interval, only the intervals that traded, each opening where the last
 * closed.
 */
const buildCandles = (points, seconds) => {
  const byBucket = new Map()
  for (const point of points) {
    const bucket = Math.floor(point.at / seconds) * seconds
    const candle = byBucket.get(bucket)
    if (!candle) {
      byBucket.set(bucket, { time: bucket, open: point.price, high: point.price, low: point.price, close: point.price, volume: point.volume })
      continue
    }
    candle.high = Math.max(candle.high, point.price)
    candle.low = Math.min(candle.low, point.price)
    candle.close = point.price
    candle.volume += point.volume
  }
  const candles = [...byBucket.values()].sort((a, b) => a.time - b.time)
  for (let i = 1; i < candles.length; i++) {
    const open = candles[i - 1].close
    candles[i].open = open
    candles[i].high = Math.max(candles[i].high, open)
    candles[i].low = Math.min(candles[i].low, open)
  }
  return candles
}

// A guard: some powers of ten have no exact reciprocal in a double, and the library throws
// "unexpected base" on them, which is exactly where memecoin prices live
const libraryHandlesTick = (minMove) => {
  const base = 1 / minMove
  if (!Number.isFinite(base) || base < 0) return false
  if (base > 1e18 || base <= 1) return true
  let rest = base
  while (rest > 1 && rest % 10 === 0) rest /= 10
  if (rest <= 1) return true
  for (rest = base; rest !== 1; ) {
    if (rest % 2 === 0) rest /= 2
    else if (rest % 5 === 0) rest /= 5
    else return false
  }
  return true
}

const safeTick = (exponent) => {
  let power = Number.isFinite(exponent) ? Math.floor(exponent) : -8
  if (power < -20) power = -20
  while (power > -20 && !libraryHandlesTick(10 ** power)) power -= 1
  return 10 ** power
}

const minMoveFor = (values) => {
  let low = Infinity
  let high = -Infinity
  for (const value of values) {
    low = Math.min(low, value)
    high = Math.max(high, value)
  }
  const byPrice = high > 0 ? safeTick(Math.floor(Math.log10(high)) - 4) : safeTick(-8)
  const spread = high - low
  return spread > 0 ? Math.min(byPrice, safeTick(Math.floor(Math.log10(spread / 20)))) : byPrice
}

/**
 * Price Chart
 * Candles and volume for one chain's market, or every chain's price as lines in Compare. Drawn
 * with TradingView's Lightweight Charts.
 *
 * @param {Object} props
 * @param {Object} props.launch The launch row (opening value, chains).
 * @param {Array} props.trades Chart trades, oldest first: { chainKey, ethWei, priceWei, at }.
 * @param {string} props.view A live chain key, or 'compare'; the page owns it, so the ticket follows.
 * @param {Function} props.onViewChange
 */
export default function PriceChart({ launch, trades = [], view, onViewChange, tokenInfo }) {
  const isOverview = view === ALL || view === COMPARE
  const prefsRaw = useSyncExternalStore(subscribePrefs, readPrefsRaw, () => null)
  const { metric, seconds } = useMemo(() => parsePrefs(prefsRaw), [prefsRaw])

  const liveChains = useMemo(() => launch.chains.filter((chain) => chain.status === 'launched' && LAUNCH_CHAINS[chain.chainKey]), [launch.chains])

  // Mcap is the price times the coin's own worldwide supply: 1B, or 1B per chain
  const totalSupply = launchTotalSupply(launch)
  const scale = metric === 'mcap' ? Number(formatUnits(totalSupply, 18)) : 1
  const openingPrice = Number(formatUnits((BigInt(launch.openingValueWei) * 10n ** 18n) / totalSupply, 18))

  // Each chain opens at the launch's opening price, the moment that chain launched
  const candlesByChain = useMemo(() => {
    const result = {}
    for (const chain of liveChains) {
      const opened = Math.floor(new Date(chain.launchedAt || launch.createdAt).getTime() / 1000)
      const points = [
        { at: opened, price: openingPrice, volume: 0 },
        ...trades
          .filter((trade) => trade.chainKey === chain.chainKey)
          .map((trade) => ({ at: trade.at, price: Number(formatUnits(BigInt(trade.priceWei), 18)), volume: Number(formatUnits(BigInt(trade.ethWei), 18)) })),
      ]
      result[chain.chainKey] = buildCandles(points, seconds).map((candle) => ({
        ...candle,
        open: candle.open * scale,
        high: candle.high * scale,
        low: candle.low * scale,
        close: candle.close * scale,
      }))
    }
    return result
  }, [liveChains, trades, seconds, scale, openingPrice, launch.createdAt])

  // Carry the latest known close across other markets' timestamps, never before launch.
  const linesByChain = useMemo(() => {
    const times = [...new Set(Object.values(candlesByChain).flatMap((candles) => candles.map(({ time }) => time)))].sort((a, b) => a - b)
    return Object.fromEntries(Object.entries(candlesByChain).map(([key, candles]) => {
      let index = 0
      let close
      return [key, times.map((time) => {
        while (index < candles.length && candles[index].time <= time) close = candles[index++].close
        return close === undefined ? { time } : { time, value: close }
      })]
    }))
  }, [candlesByChain])

  // The people the viewer follows, and the viewer, as faces on the trades they made
  const router = useRouter()
  const routerRef = useRef(router)
  const { address } = useEvmWallet()
  const viewer = address?.toLowerCase() ?? null
  const traders = useMemo(() => [...new Set(trades.map((trade) => trade.trader?.toLowerCase()).filter(Boolean))].sort(), [trades])
  const others = useMemo(() => traders.filter((trader) => trader !== viewer), [traders, viewer])
  const { data: followed } = useSWR(viewer && others.length ? ['chart-followed', viewer, others.join(',')] : null, () => fetchFollowed(viewer, others), {
    revalidateOnFocus: false,
  })
  const faces = useMemo(() => (viewer ? [...(traders.includes(viewer) ? [viewer] : []), ...(followed ?? [])] : []), [viewer, traders, followed])
  const { data: profiles } = useSWR(faces.length ? ['chart-faces', faces.join(',')] : null, async () =>
    Object.fromEntries(await Promise.all(faces.map(async (face) => [face, await profileFetcher(face)]))),
  )

  // One face per trader per candle, at the price they last traded there; biggest trades first, so
  // the primitive's collision pass keeps them nearest their candle
  const facesByChain = useMemo(() => {
    if (!faces.length) return {}
    const known = new Set(faces)
    const groups = new Map()
    for (const trade of trades) {
      const who = trade.trader?.toLowerCase()
      if (!known.has(who)) continue
      const time = Math.floor(trade.at / seconds) * seconds
      const id = `${trade.chainKey}:${time}:${who}`
      const group = groups.get(id) ?? { chainKey: trade.chainKey, time, who, size: 0 }
      group.price = Number(formatUnits(BigInt(trade.priceWei), 18)) * scale
      group.side = trade.side === 'sell' ? 1 : 0
      group.size += Number(formatUnits(BigInt(trade.ethWei), 18))
      groups.set(id, group)
    }
    const byCandle = new Map()
    for (const group of groups.values()) {
      const id = `${group.chainKey}:${group.time}`
      byCandle.set(id, [...(byCandle.get(id) ?? []), group])
    }
    const result = {}
    for (const candle of byCandle.values()) {
      const sorted = candle.sort((a, b) => b.size - a.size)
      const shown = sorted.slice(0, FACES_PER_CANDLE)
      shown.forEach((group, index) => {
        const profile = profiles?.[group.who]
        const name = group.who === viewer ? 'You' : profile?.name || group.who
        result[group.chainKey] ??= []
        result[group.chainKey].push({
          time: group.time,
          price: group.price,
          side: group.side,
          size: group.size,
          radius: FACE_RADIUS,
          name,
          address: group.who,
          image: profile?.profileImage ?? null,
          // The viewer's own trades read as B or S when there is no avatar to show
          initial: group.who === viewer && !profile?.profileImage ? (group.side === 1 ? 'S' : 'B') : name.replace(/^0x/, '').slice(0, 1).toUpperCase(),
          extra: index === shown.length - 1 ? sorted.length - shown.length : 0,
          href: profilePath(group.who, profile?.username),
        })
      })
    }
    for (const markers of Object.values(result)) markers.sort((a, b) => b.size - a.size)
    return result
  }, [faces, trades, seconds, scale, profiles, viewer])

  // The viewer's average entry and exit on each chain: every chain is its own market, so each
  // series carries only the trades made there
  const averagesByChain = useMemo(() => {
    if (!viewer) return {}
    const result = {}
    for (const chain of liveChains) {
      const { entry, exit } = averagePrices(tradesOf(trades.filter((trade) => trade.chainKey === chain.chainKey), viewer))
      const toChart = (wei) => (wei == null ? null : Number(formatUnits(wei, 18)) * scale)
      if (entry != null || exit != null) result[chain.chainKey] = { entry: toChart(entry), exit: toChart(exit) }
    }
    return result
  }, [viewer, liveChains, trades, scale])
  const priceLinesRef = useRef([])

  const sectionRef = useRef(null)
  const containerRef = useRef(null)
  const chartRef = useRef(null)
  const viewportRef = useRef(null)
  const updatingViewportRef = useRef(false)
  const viewStatesRef = useRef({})
  const seriesSignatureRef = useRef(null)
  const viewportFrameRef = useRef(null)
  const viewportSaveRef = useRef(null)
  const libRef = useRef(null)
  const seriesRef = useRef([])
  const colorsRef = useRef(null)
  const [ready, setReady] = useState(false)
  // Bumped when the platform theme changes, so the series repaint in its colours
  const [themeTick, setThemeTick] = useState(0)
  const [hovered, setHovered] = useState(null)
  const [readout, setReadout] = useState(null)

  const rememberViewport = (persist = true) => {
    const snapshot = viewportRef.current
    if (!snapshot || updatingViewportRef.current) return
    const range = chartRef.current?.timeScale().getVisibleLogicalRange()
    if (!range) return
    snapshot.range = { ...range }
    const window = captureChartWindow(snapshot)
    if (!window) return
    if (sectionRef.current) {
      sectionRef.current.dataset.chartView = snapshot.stateKey
      sectionRef.current.dataset.visibleFrom = String(window.from)
      sectionRef.current.dataset.visibleTo = String(window.to)
    }
    if (!persist) return
    viewStatesRef.current[snapshot.stateKey] = {
      ...window,
      range: { ...range },
      dataKey: `${snapshot.times.length}:${snapshot.times[0]}:${snapshot.times.at(-1)}`,
    }
    clearTimeout(viewportSaveRef.current)
    viewportSaveRef.current = setTimeout(() => writeChartViews(snapshot.token, viewStatesRef.current), 200)
  }

  const resetView = () => {
    const chart = chartRef.current
    if (!chart || updatingViewportRef.current) return
    const bars = viewportRef.current?.times?.length ?? 0
    if (fitsAtTerminalWidth(chart, bars)) showFromLeft(chart)
    else chart.timeScale().fitContent()
    requestAnimationFrame(() => requestAnimationFrame(() => rememberViewport()))
  }

  // Read from the document, not the click: Esc and the browser's own controls exit without telling
  // us. iPhone Safari has no element fullscreen, so the button hides there.
  const isFullscreen = useSyncExternalStore(subscribeFullscreen, () => Boolean(sectionRef.current) && document.fullscreenElement === sectionRef.current, () => false)
  const canFullscreen = useSyncExternalStore(subscribeFullscreen, () => document.fullscreenEnabled === true, () => false)

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.()
    else sectionRef.current?.requestFullscreen?.().catch(() => {})
  }

  // Build the chart once, client-only; the series are swapped per view below
  useEffect(() => {
    let disposed = false
    viewStatesRef.current = readChartViews(launch.token)
    const element = containerRef.current
    if (!element) return undefined
    let interacting = false
    let inputTimer = null
    const beginInteraction = () => { interacting = true }
    const saveInteraction = () => {
      const stateKey = viewportRef.current?.stateKey
      clearTimeout(inputTimer)
      inputTimer = setTimeout(() => {
        if (viewportRef.current?.stateKey === stateKey) rememberViewport()
      }, 150)
    }
    const endInteraction = () => {
      if (!interacting) return
      interacting = false
      rememberViewport()
      saveInteraction()
    }
    element.addEventListener('pointerdown', beginInteraction)
    element.addEventListener('wheel', saveInteraction, { passive: true })
    window.addEventListener('pointerup', endInteraction)

    import('lightweight-charts').then((lib) => {
      if (disposed || !containerRef.current) return
      const colors = readColors(element)
      colorsRef.current = colors
      const theme = themeOptions(colors, lib)
      const chart = lib.createChart(element, {
        autoSize: true,
        ...theme,
        layout: { ...theme.layout, fontSize: 10, attributionLogo: true },
        rightPriceScale: { borderVisible: false, ticksVisible: false, entireTextOnly: true, scaleMargins: { top: 0.08, bottom: 0.08 } },
        timeScale: { borderVisible: false, ticksVisible: false, timeVisible: true, secondsVisible: false, barSpacing: BAR_SPACING, minBarSpacing: 0.5, maxBarSpacing: MAX_BAR_SPACING, rightOffset: 6 },
        handleScale: { axisPressedMouseMove: { time: true, price: false } },
        kineticScroll: { mouse: false, touch: false },
      })
      // A face under the pointer: its profile opens on click
      const faceAt = (point) => {
        if (!point) return null
        for (const { avatars } of seriesRef.current) {
          const marker = avatars?.hitTest(point.x, point.y)
          if (marker) return marker
        }
        return null
      }
      chart.subscribeClick((param) => {
        const marker = faceAt(param.point)
        if (marker?.href) routerRef.current.push(marker.href)
      })
      chart.subscribeCrosshairMove((param) => {
        element.style.cursor = faceAt(param.point) ? 'pointer' : ''
        const first = seriesRef.current[0]
        setHovered(first && param?.seriesData ? (param.seriesData.get(first.series) ?? null) : null)
        if (!param.point || typeof param.time !== 'number' || param.point.x < 0 || param.point.y < 0 || param.point.x > element.clientWidth || param.point.y > element.clientHeight) {
          setReadout(null)
          return
        }
        const rows = seriesRef.current.filter(({ kind }) => kind === 'line').map(({ key, series }) => ({
          key,
          value: param.seriesData.get(series)?.value,
        }))
        setReadout(rows.length ? { time: param.time, x: Math.max(8, Math.min(param.point.x + 16, element.clientWidth - 260)), rows } : null)
      })
      chartRef.current = chart
      chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (range) rememberViewport(false)
      })
      libRef.current = lib
      setReady(true)
    })

    // The theme is the root's data-theme, or the system's when it follows the system
    const retheme = () => {
      const chart = chartRef.current
      const lib = libRef.current
      if (!chart || !lib) return
      colorsRef.current = readColors(element)
      chart.applyOptions(themeOptions(colorsRef.current, lib))
      setThemeTick((tick) => tick + 1)
    }
    const observer = new MutationObserver(retheme)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
    const system = window.matchMedia('(prefers-color-scheme: dark)')
    system.addEventListener('change', retheme)

    return () => {
      clearTimeout(inputTimer)
      element.removeEventListener('pointerdown', beginInteraction)
      element.removeEventListener('wheel', saveInteraction)
      window.removeEventListener('pointerup', endInteraction)
      clearTimeout(viewportSaveRef.current)
      if (viewportFrameRef.current) cancelAnimationFrame(viewportFrameRef.current)
      writeChartViews(launch.token, viewStatesRef.current)
      disposed = true
      observer.disconnect()
      system.removeEventListener('change', retheme)
      setReady(false)
      chartRef.current?.remove()
      chartRef.current = null
      viewportRef.current = null
      updatingViewportRef.current = false
      seriesRef.current = []
      seriesSignatureRef.current = null
    }
  }, [launch.token])

  // Rebuild the series when the view changes: candles + volume for one chain, a line per chain
  // in Compare
  useEffect(() => {
    const chart = chartRef.current
    const lib = libRef.current
    const colors = colorsRef.current
    if (!ready || !chart || !lib || !colors) return

    const signature = `${view}:${liveChains.map((chain) => chain.chainKey).join(',')}:${themeTick}`
    if (seriesSignatureRef.current === signature) return
    rememberViewport(false)
    updatingViewportRef.current = true
    seriesSignatureRef.current = signature
    for (const { series } of seriesRef.current) chart.removeSeries(series)
    seriesRef.current = []

    if (isOverview) {
      for (const chain of liveChains) {
        const series = chart.addSeries(lib.LineSeries, {
          color: LAUNCH_CHAINS[chain.chainKey].primaryColor,
          lineWidth: 2,
          // Steps, not curves: a price moves only when someone trades, and a curve would draw a
          // gradual climb that never happened
          lineType: lib.LineType.WithSteps,
          // The axis label marks each chain's last price; a dashed level per chain on top of it
          // only crowds the band where the lines already sit close together
          priceLineVisible: false,
          title: LAUNCH_CHAINS[chain.chainKey].shortName,
          autoscaleInfoProvider: keepPriceRange,
        })
        const avatars = createTraderAvatarsPrimitive({ up: colors.up, down: colors.down })
        series.attachPrimitive(avatars)
        seriesRef.current.push({ key: chain.chainKey, series, kind: 'line', avatars })
      }
    } else {
      const candles = chart.addSeries(lib.CandlestickSeries, {
        upColor: colors.up,
        downColor: colors.down,
        borderVisible: false,
        wickUpColor: colors.up,
        wickDownColor: colors.down,
        priceLineStyle: lib.LineStyle.Dotted,
        priceLineWidth: 1,
        priceLineColor: ink(colors),
        autoscaleInfoProvider: keepPriceRange,
      })
      const volume = chart.addSeries(lib.HistogramSeries, { priceScaleId: 'right', lastValueVisible: false, priceLineVisible: false }, 1)
      volume.priceScale().applyOptions({ scaleMargins: { top: 0.2, bottom: 0 } })
      const [pricePane, volumePane] = chart.panes()
      pricePane?.setStretchFactor(PANE_SPLIT[0])
      volumePane?.setStretchFactor(PANE_SPLIT[1])
      const avatars = createTraderAvatarsPrimitive({ up: colors.up, down: colors.down })
      candles.attachPrimitive(avatars)
      seriesRef.current.push({ key: view, series: candles, kind: 'candles', avatars }, { key: view, series: volume, kind: 'volume' })
    }
    setHovered(null)
    setReadout(null)
  }, [ready, view, liveChains, isOverview, themeTick])

  // Feed the series; a new poll never rebuilds them, so the viewer's pan and zoom stay put
  useEffect(() => {
    const chart = chartRef.current
    const colors = colorsRef.current
    if (!ready || !chart || !colors || !seriesRef.current.length) return

    rememberViewport(false)
    if (viewportFrameRef.current) cancelAnimationFrame(viewportFrameRef.current)
    updatingViewportRef.current = true
    const previous = viewportRef.current
    chart.timeScale().applyOptions({ timeVisible: seconds < 86400, secondsVisible: seconds < 60 })

    const shown = isOverview ? Object.values(candlesByChain).flat() : (candlesByChain[view] ?? [])
    const times = [...new Set(shown.map((candle) => candle.time))].sort((a, b) => a - b)
    const stateKey = chartViewKey(view, seconds, metric)
    // A remembered window only within this visit: one kept from an earlier visit points at the
    // past now that the candles run up to the present, and pins the chart there
    const sameVisit = previous?.token === launch.token
    const storedWindow = sameVisit ? viewStatesRef.current[stateKey] : null
    const savedWindow = storedWindow ?? (sameVisit ? captureChartWindow(previous) : null)
    // Watching the newest candle: keep watching it as new ones arrive, at the same zoom
    const followLive = sameVisit && previous.range && previous.times?.length > 0 && previous.range.to >= previous.times.length - 2
    const dataKey = `${times.length}:${times[0]}:${times.at(-1)}`
    const savedRange = storedWindow?.dataKey === dataKey && storedWindow.range
      ? storedWindow.range
      : restoreChartWindow(savedWindow, times, seconds)
    const priceFormat = { type: 'custom', minMove: minMoveFor(shown.flatMap((candle) => [candle.low, candle.high])), formatter: (value) => formatValue(value, 6) }

    for (const { key, series, kind } of seriesRef.current) {
      const candles = candlesByChain[key] ?? []
      if (kind === 'line') {
        series.applyOptions({ priceFormat })
        series.setData(linesByChain[key] ?? [])
      } else if (kind === 'candles') {
        series.applyOptions({ priceFormat })
        series.setData(candles.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })))
      } else {
        series.applyOptions({ priceFormat: { type: 'custom', minMove: 1e-9, formatter: (value) => formatValue(value, 3) } })
        series.setData(
          // Dim, so the volume sits under the candles rather than competing with them
          candles.map(({ time, volume, open, close }) => (volume > 0 ? { time, value: volume, color: withAlpha(close >= open ? colors.up : colors.down, '59') } : { time })),
        )
      }
    }
    // Young enough that everything fits at terminal width: nothing to zoom into, so both views start
    // from the left and fill in towards now, rather than a saved window stretched over them
    const young = fitsAtTerminalWidth(chart, times.length)
    const keepRange = savedRange && !young
    const holdRange = () => {
      chart.timeScale().setVisibleLogicalRange(savedRange)
      if (followLive) chart.timeScale().scrollToRealTime()
    }
    // The default view until the viewer pans or zooms; chain, interval and metric changes keep theirs
    if (keepRange) holdRange()
    else if (young) showFromLeft(chart)
    else if (isOverview) chart.timeScale().fitContent()
    else showFromRight(chart)
    viewportRef.current = { token: launch.token, stateKey, view, times, seconds, range: chart.timeScale().getVisibleLogicalRange() ?? (keepRange ? savedRange : null) }
    // Chart layout events are delivered on animation frames. Keep them from replacing the
    // requested window with an intermediate range while series and pane geometry settle.
    viewportFrameRef.current = requestAnimationFrame(() => {
      if (keepRange) holdRange()
      viewportFrameRef.current = requestAnimationFrame(() => {
        updatingViewportRef.current = false
        rememberViewport(false)
        if (!viewStatesRef.current[stateKey]) rememberViewport()
      })
    })
  }, [ready, view, candlesByChain, linesByChain, isOverview, themeTick, seconds, metric, launch.token])

  // The faces ride on whichever series show their chain; set apart from the data, so a new face
  // never resets the viewer's pan and zoom
  useEffect(() => {
    routerRef.current = router
  }, [router])
  useEffect(() => {
    if (!ready) return
    for (const { key, avatars } of seriesRef.current) avatars?.setMarkers(facesByChain[key] ?? [])
  }, [ready, view, facesByChain, themeTick])

  // The viewer's average entry and exit as dashed levels, labelled on the price axis. Only on one
  // chain's candles: in All every chain would add its own pair in the same two colours, a stack of
  // look-alike labels with no way to tell whose market each is. The legend carries them there.
  useEffect(() => {
    const lib = libRef.current
    const colors = colorsRef.current
    if (!ready || !lib || !colors) return
    for (const { series, line } of priceLinesRef.current) {
      try {
        series.removePriceLine(line)
      } catch {
        // Its series went with the last view change, and the line with it
      }
    }
    priceLinesRef.current = []
    for (const { key, series, kind } of seriesRef.current) {
      const averages = kind === 'candles' ? averagesByChain[key] : null
      if (!averages) continue
      for (const [price, title, color] of [[averages.entry, 'Avg entry', colors.entry], [averages.exit, 'Avg exit', colors.exit]]) {
        if (price == null) continue
        const line = series.createPriceLine({ price, title, color, lineWidth: 1, lineStyle: lib.LineStyle.Dashed, axisLabelVisible: true })
        priceLinesRef.current.push({ series, line })
      }
    }
  }, [ready, view, averagesByChain, themeTick])

  if (!liveChains.length) return (
    <section className={styles.chart} aria-label="Price history by chain">
      {tokenInfo && <div className={styles.chart__tokenInfo}>{tokenInfo}</div>}
      <p className={styles.chart__empty}>The chart starts once the coin is live on a chain.</p>
    </section>
  )

  const viewOptions = [
    { value: ALL, label: 'All' },
    ...liveChains.map((chain) => {
      const network = LAUNCH_CHAINS[chain.chainKey]
      return {
        value: chain.chainKey,
        label: (
          <span className={styles.chart__chainLabel}>
            <img src={network.iconUrl} alt="" width={14} height={14} />
            {network.shortName}
          </span>
        ),
      }
    }),
  ]
  const unit = 'ETH'
  const single = !isOverview ? (candlesByChain[view] ?? []) : []
  const active = hovered && 'open' in hovered ? hovered : single[single.length - 1]
  const activeVolume = single.find((candle) => candle.time === active?.time)?.volume ?? 0
  const tradedHere = isOverview || trades.some((trade) => trade.chainKey === view)

  return (
    <section ref={sectionRef} className={styles.chart} aria-label="Price history by chain">
      {tokenInfo && <div className={styles.chart__tokenInfo}>{tokenInfo}</div>}
      <header className={styles.chart__header}>
        <SegmentedControl options={viewOptions} value={view} onChange={onViewChange} label="Chart chain" as="tabs" size="sm" />

        <div className={styles.chart__controls}>
          <button type="button" className={styles.chart__maximize} onClick={resetView} aria-label="Reset chart view" title="Reset view">
            <ArrowCounterClockwiseIcon size={14} aria-hidden="true" />
          </button>
          {canFullscreen && (
            <button
              type="button"
              className={styles.chart__maximize}
              aria-pressed={isFullscreen}
              aria-label={isFullscreen ? 'Restore chart size' : 'Maximize chart'}
              title={isFullscreen ? 'Restore' : 'Maximize'}
              onClick={toggleFullscreen}
            >
              {isFullscreen ? <CornersInIcon size={14} weight="bold" /> : <CornersOutIcon size={14} weight="bold" />}
            </button>
          )}
        </div>
      </header>

      <div className={styles.chart__bar}>
        {isOverview ? (
          <ul className={styles.chart__legend}>
            {liveChains.map((chain) => {
              const network = LAUNCH_CHAINS[chain.chainKey]
              const candles = candlesByChain[chain.chainKey] ?? []
              const averages = averagesByChain[chain.chainKey]
              return (
                <li key={chain.chainKey} style={{ '--chain-color': network.primaryColor }}>
                  <i aria-hidden="true" />
                  {network.shortName} <strong>{formatValue(candles[candles.length - 1]?.close ?? 0, 6)} {unit}</strong>
                  {averages?.entry != null && (
                    <span className={clsx(styles.chart__average, styles['chart__average--entry'])}>Avg entry {formatValue(averages.entry, 4)}</span>
                  )}
                  {averages?.exit != null && (
                    <span className={clsx(styles.chart__average, styles['chart__average--exit'])}>Avg exit {formatValue(averages.exit, 4)}</span>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <dl className={clsx(styles.chart__ohlc, active && active.close < active.open ? styles['chart__ohlc--down'] : styles['chart__ohlc--up'])}>
            {[
              ['O', active?.open],
              ['H', active?.high],
              ['L', active?.low],
              ['C', active?.close],
            ].map(([letter, value]) => (
              <div key={letter}>
                <dt>{letter}</dt>
                <dd>{formatValue(value ?? 0, 6)}</dd>
              </div>
            ))}
            <div>
              <dt>V</dt>
              <dd>
                {formatValue(activeVolume, 4)} {unit}
              </dd>
            </div>
          </dl>
        )}
        <div className={styles.chart__pickers}>
          <OptionPicker value={metric} onChange={(value) => writePrefs({ metric: value })} options={METRICS} ariaLabel="Chart metric" triggerClassName={styles.chart__picker} panelClassName={styles.chart__menu} placement="bottom-end" />
          <OptionPicker value={seconds} onChange={(value) => writePrefs({ seconds: value })} options={INTERVALS} ariaLabel="Candle interval" triggerClassName={styles.chart__picker} panelClassName={styles.chart__menu} placement="bottom-end" />
        </div>
      </div>

      <div className={styles.chart__stage}>
        <div ref={containerRef} className={styles.chart__canvas} />
        {isOverview && readout && (
          <div className={styles.chart__readout} style={{ left: readout.x }} aria-label="Network prices at cursor">
            <time dateTime={new Date(readout.time * 1000).toISOString()}>{(seconds < 60 ? hoverTimeSeconds : hoverTime).format(new Date(readout.time * 1000))}</time>
            <dl>
              {readout.rows.map(({ key, value }) => (
                <div key={key}>
                  <dt style={{ '--chain-color': LAUNCH_CHAINS[key].primaryColor }}>{LAUNCH_CHAINS[key].shortName}</dt>
                  <dd>{formatValue(value, 6)}{Number.isFinite(value) ? ` ${unit}` : ''}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {!tradedHere && <p className={styles.chart__note}>No trades on {LAUNCH_CHAINS[view]?.name} yet. The candle is the opening price.</p>}
      </div>
    </section>
  )
}
