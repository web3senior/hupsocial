'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import clsx from 'clsx'
import { ArrowsOutSimpleIcon, CornersInIcon, CornersOutIcon, PowerIcon, SkipBackIcon, SkipForwardIcon } from '@phosphor-icons/react'
import { RADIO_FREQ_MAX, RADIO_FREQ_MIN, RADIO_FREQ_STEP } from '@/config/radio'
import { freqLabel } from '@/lib/radio/shared'
import { useRadioDial } from '@/hooks/useRadio'
import { DOCK_TOP_CLEARANCE, useRadioStore } from '@/stores/useRadioStore'
import { useVoiceStore } from '@/stores/useVoiceStore'
import { Spinner } from '@/components/Loading'
import { seekStation, statusLine } from './RadioSet'
import styles from './RadioDock.module.scss'

// Gap kept between the radio and every viewport edge
const EDGE = 12
// Movement before a press on the grille counts as a drag rather than a tap
const DRAG_THRESHOLD = 4
const KEY_STEP = 15
// Gap between the header's buttons and the radio's cabinet in its top-right spot, roomy enough for the antenna
const HEADER_GAP = 40
// A tap on the grille walks the corners in this order; null is its place on top of "+"
const CORNERS = [null, 'bottom-left', 'top-left', 'top-right']
const CORNER_NAMES = { 'bottom-left': 'bottom left', 'top-left': 'top left', 'top-right': 'top right' }
const SIGNAL_BARS = [1, 2, 3, 4]
const SIGNAL_STRENGTH = { off: 0, tuning: 1, static: 0, offair: 2, locked: 4 }

/**
 * Hup Radio's player away from /radio: a small tabletop radio that starts in the top-right, under the header's buttons
 * (its corner cycle can also park it on top of the floating column's "+" button), in the
 * receiver's dark-and-amber finish. Its screen shows the frequency,
 * signal and what is playing; its keys seek, switch power and open /radio. The speaker grille is
 * the handle: drag it anywhere, nudge it with the arrow keys, or tap it to send the radio to the
 * next corner. Wherever it is left it stays inside the viewport, and comes back there next visit.
 *
 * Shown only while the radio is on: turning it off from its power key puts it away, and /radio
 * (in the sidebar) is where it is switched back on.
 */
function DockedRadio({ pathname }) {
  const { dial } = useRadioDial(null)
  const freq = useRadioStore((state) => state.freq)
  const powered = useRadioStore((state) => state.powered)
  const signal = useRadioStore((state) => state.signal)
  const nowPlaying = useRadioStore((state) => state.nowPlaying)
  const buffering = useRadioStore((state) => state.buffering)
  const setFreq = useRadioStore((state) => state.setFreq)
  const togglePower = useRadioStore((state) => state.togglePower)
  const position = useRadioStore((state) => state.dockPosition)
  const setPosition = useRadioStore((state) => state.setDockPosition)
  const mini = useRadioStore((state) => state.dockStyle === 'mini')
  const setDockStyle = useRadioStore((state) => state.setDockStyle)
  const isVoiceHome = useVoiceStore((state) => state.position === null)

  const dockRef = useRef(null)
  const probeRef = useRef(null)
  const dragRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  const [live, setLive] = useState('')

  const stations = dial?.stations ?? []
  const shownSignal = powered ? signal : 'off'
  const strength = SIGNAL_STRENGTH[shownSignal] ?? 0
  const stationName = nowPlaying?.stationName || stations.find((station) => station.freq === freq)?.name || ''
  // The track's cover, else the station logo; nothing while the radio is off
  const artwork = powered ? nowPlaying?.artwork || stations.find((station) => station.freq === freq)?.logoUrl || null : null
  const needleAt = `${4 + ((freq - RADIO_FREQ_MIN) / (RADIO_FREQ_MAX - RADIO_FREQ_MIN)) * 92}%`

  const announce = (message) => {
    setLive(message)
    setTimeout(() => setLive(''), 1000)
  }

  // --- Position ---

  /** The nearest spot inside the viewport, clear of the bottom navigation on phones. */
  const clamp = useCallback((x, y) => {
    const dock = dockRef.current
    if (!dock) return { x, y }
    const bottomNav = probeRef.current?.offsetHeight ?? 0
    const maxX = Math.max(EDGE, window.innerWidth - dock.offsetWidth - EDGE)
    const maxY = Math.max(EDGE, window.innerHeight - dock.offsetHeight - EDGE - bottomNav)
    return { x: Math.round(Math.min(Math.max(x, EDGE), maxX)), y: Math.round(Math.min(Math.max(y, EDGE), maxY)) }
  }, [])

  const place = useCallback((next) => {
    const dock = dockRef.current
    if (!dock) return
    dock.style.left = `${next.x}px`
    dock.style.top = `${next.y}px`
  }, [])

  /**
   * A spot on screen as it is saved: its distance from the nearest side horizontally and
   * vertically, like the chat box pinned to the bottom-right. A radio left near the bottom-right
   * keeps its gap to those edges when the window changes size instead of drifting with the
   * top-left, which is where a plain x/y would keep it.
   */
  const anchor = useCallback((spot) => {
    const dock = dockRef.current
    if (!dock) return null
    const right = window.innerWidth - spot.x - dock.offsetWidth
    const bottom = window.innerHeight - spot.y - dock.offsetHeight
    return {
      h: spot.x <= right ? 'left' : 'right',
      dx: Math.round(Math.max(0, Math.min(spot.x, right))),
      v: spot.y <= bottom ? 'top' : 'bottom',
      dy: Math.round(Math.max(0, Math.min(spot.y, bottom))),
    }
  }, [])

  /**
   * The top-right spot: right edge lined up with the header's controls (search, Connect) and just
   * below them, so it never covers them. Null when the header has no buttons on this page.
   */
  const underHeader = useCallback(() => {
    const dock = dockRef.current
    const controls = document.querySelector('[data-header-controls]')
    const rect = controls?.getBoundingClientRect()
    if (!dock || !rect?.width) return null
    const clearance = document.querySelector('[data-radio-clearance]')?.getBoundingClientRect().bottom ?? 0
    return clamp(rect.right - dock.offsetWidth, Math.max(rect.bottom, clearance) + HEADER_GAP)
  }, [clamp])

  /** The bottom-left spot: in the corner, or above the like hearts and voice dots on a screen too narrow for both. */
  const inBottomLeft = useCallback(() => {
    const dock = dockRef.current
    // Hearts are stacked over the dots, so the first match is the top of the stack
    const stack = document.querySelector('[data-floating-action], [data-voice-home] > button')?.getBoundingClientRect()
    const isCovered = dock && stack && stack.left + stack.width / 2 < EDGE + dock.offsetWidth
    return clamp(EDGE, isCovered ? stack.top - EDGE - dock.offsetHeight : Infinity)
  }, [clamp])

  /** Where a saved spot lands in this window, kept on screen. Older x/y saves still read. */
  const resolve = useCallback(
    (saved) => {
      const dock = dockRef.current
      if (!dock || !saved) return null
      if (saved.corner === 'top-right') {
        const under = underHeader()
        if (under) return under
      }
      if (saved.corner === 'bottom-left') return inBottomLeft()
      if (!saved.h) return clamp(saved.x, saved.y)
      const x = saved.h === 'left' ? saved.dx : window.innerWidth - dock.offsetWidth - saved.dx
      const y = saved.v === 'top' ? saved.dy : window.innerHeight - dock.offsetHeight - saved.dy
      return clamp(x, y)
    },
    [clamp, underHeader, inBottomLeft],
  )

  // A saved spot is laid out against this window before paint, so it never opens off screen
  useLayoutEffect(() => {
    const spot = resolve(position)
    if (spot) place(spot)
  }, [pathname, position, resolve, place])

  // …and again whenever the window or the radio changes size. Only laid out, never re-saved: the
  // anchor is the listener's intent, so shrinking the window and growing it back returns the radio
  // to exactly where it was.
  useEffect(() => {
    if (!position) return
    const refit = () => {
      const spot = resolve(useRadioStore.getState().dockPosition)
      if (spot) place(spot)
    }
    const observer = new ResizeObserver(refit)
    if (dockRef.current) observer.observe(dockRef.current)
    // The header's controls change width with the sidebar and the wallet, which moves the top-right spot
    const controls = document.querySelector('[data-header-controls]')
    if (controls) observer.observe(controls)
    const clearance = document.querySelector('[data-radio-clearance]')
    if (clearance) observer.observe(clearance)
    // Hearts and dots come and go in the floating column, and a reply bar lifts it with padding
    const column = dockRef.current?.parentElement
    if (column) observer.observe(column, { box: 'border-box' })
    window.addEventListener('resize', refit)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', refit)
    }
  }, [pathname, position, isVoiceHome, resolve, place])

  const cornerPosition = (corner) => {
    const far = clamp(Infinity, Infinity)
    if (corner === 'bottom-left') return inBottomLeft()
    if (corner === 'top-left') return { x: EDGE, y: EDGE }
    // Top-right sits under the header's controls so it never covers search or Connect
    return underHeader() ?? { x: far.x, y: Math.min(DOCK_TOP_CLEARANCE, far.y) }
  }

  /** A tap: the next corner, wrapping back to its place on top of "+". */
  const nextCorner = () => {
    const next = CORNERS[(CORNERS.indexOf(position?.corner ?? null) + 1) % CORNERS.length]
    if (!next) {
      setPosition(null)
      dockRef.current?.style.removeProperty('left')
      dockRef.current?.style.removeProperty('top')
      announce('Radio back on top of the create button')
      return
    }
    setPosition({ ...anchor(cornerPosition(next)), corner: next })
    announce(`Radio moved to the ${CORNER_NAMES[next]}`)
  }

  const onPointerDown = (event) => {
    if (event.button !== 0) return
    const rect = dockRef.current.getBoundingClientRect()
    dragRef.current = { startX: event.clientX, startY: event.clientY, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const onPointerMove = (event) => {
    const drag = dragRef.current
    if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_THRESHOLD) return
    if (!drag.moved) {
      drag.moved = true
      // Lifted out of the column at the spot it was grabbed, so it does not jump on the first move
      const rect = dockRef.current.getBoundingClientRect()
      place({ x: rect.left, y: rect.top })
      setDragging(true)
    }
    // Written straight to the element while dragging; the store only hears about the final spot
    drag.last = clamp(event.clientX - drag.offsetX, event.clientY - drag.offsetY)
    place(drag.last)
  }

  const onLostPointerCapture = () => {
    const drag = dragRef.current
    dragRef.current = null
    setDragging(false)
    if (drag?.moved && drag.last) {
      if (dockRef.current) dockRef.current.dataset.justDragged = 'true'
      setPosition(anchor(drag.last))
      announce('Radio moved')
    }
  }

  const onGrilleClick = (event) => {
    // A drag ends in a click too; only a press that never moved is a tap
    if (event.detail > 0 && dockRef.current?.dataset.justDragged === 'true') {
      delete dockRef.current.dataset.justDragged
      return
    }
    nextCorner()
  }

  const onGrilleKeyDown = (event) => {
    const step = { ArrowLeft: [-KEY_STEP, 0], ArrowRight: [KEY_STEP, 0], ArrowUp: [0, -KEY_STEP], ArrowDown: [0, KEY_STEP] }[event.key]
    if (!step) return
    event.preventDefault()
    const rect = dockRef.current.getBoundingClientRect()
    const next = clamp(rect.left + step[0], rect.top + step[1])
    place(next)
    setPosition(anchor(next))
  }

  // --- Style ---

  /** Full tabletop set ⇄ mini row. The ResizeObserver above keeps it anchored where it was left. */
  const toggleStyle = () => {
    setDockStyle(mini ? 'full' : 'mini')
    announce(mini ? 'Radio set to full size' : 'Radio set to mini')
  }

  // --- Tuning ---

  const seek = (direction) => {
    const next = seekStation(stations, freq, direction)
    setFreq(next ?? freq + direction * RADIO_FREQ_STEP)
  }

  return (
    <>
      <section
        ref={dockRef}
        className={clsx(styles.dock, position && styles['dock--placed'], mini && styles['dock--mini'], dragging && styles['dock--dragging'], !powered && styles['dock--idle'], powered && styles['dock--on'])}
        aria-label="Hup Radio"
      >
        <span className={styles.dock__antenna} aria-hidden="true" />
        <span className={styles.dock__handle} aria-hidden="true" />

        <div className={styles.dock__body}>
          <button
            type="button"
            className={clsx(styles.dock__grille, dragging && styles['dock__grille--dragging'])}
            aria-label="Move the radio. Drag, use the arrow keys, or press to send it to the next corner."
            title="Drag to move"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onLostPointerCapture={onLostPointerCapture}
            onClick={onGrilleClick}
            onKeyDown={onGrilleKeyDown}
          />

          <div className={styles.dock__panel}>
            <div className={clsx(styles.dock__screen, artwork && styles['dock__screen--art'])} style={{ '--needle-at': needleAt }} aria-live="polite">
              {artwork && <img className={styles.dock__art} src={artwork} alt="" />}
              <div className={styles.dock__readout}>
                <span className={styles.dock__freq}>{freqLabel(freq)}</span>
                <span className={styles.dock__band}>FM</span>
                <span className={styles.dock__bars} aria-hidden="true">
                  {SIGNAL_BARS.map((bar) => (
                    <span key={bar} className={clsx(styles.dock__bar, bar <= strength && styles['dock__bar--on'])} style={{ '--bar': bar }} />
                  ))}
                </span>
              </div>
              <span className={styles.dock__title}>
                {powered && buffering && <Spinner size={9} className={styles.dock__loading} label="Loading the track" />}
                {statusLine(shownSignal, nowPlaying, freq)}
              </span>
              {/* Always rendered so the glass keeps one height with or without a station name */}
              <span className={clsx(styles.dock__station, !stationName && styles['dock__station--empty'])} aria-hidden={!stationName || undefined}>
                {stationName || ' '}
              </span>
            </div>

            <div className={styles.dock__keys}>
              <button type="button" className={clsx(styles.dock__key, styles['dock__key--prev'])} onClick={() => seek(-1)} aria-label="Previous station">
                <SkipBackIcon size={14} weight="fill" />
              </button>
              <button
                type="button"
                className={clsx(styles.dock__knob, powered && styles['dock__knob--on'])}
                onClick={togglePower}
                aria-label={powered ? 'Turn the radio off' : 'Turn the radio on'}
                aria-pressed={powered}
              >
                <PowerIcon size={15} weight="bold" />
              </button>
              <button type="button" className={clsx(styles.dock__key, styles['dock__key--next'])} onClick={() => seek(1)} aria-label="Next station">
                <SkipForwardIcon size={14} weight="fill" />
              </button>
              <button
                type="button"
                className={clsx(styles.dock__key, styles['dock__key--style'])}
                onClick={toggleStyle}
                aria-label={mini ? 'Full size radio' : 'Mini radio'}
                title={mini ? 'Full size' : 'Mini'}
              >
                {mini ? <CornersOutIcon size={13} weight="bold" /> : <CornersInIcon size={13} weight="bold" />}
              </button>
              <Link href="/radio" className={clsx(styles.dock__key, styles['dock__key--open'])} aria-label="Open Hup Radio">
                <ArrowsOutSimpleIcon size={13} weight="bold" />
              </Link>
            </div>
          </div>
        </div>

        <span className={styles.dock__feet} aria-hidden="true" />
      </section>
      {/* Measures the phone bottom navigation so the radio is never dropped behind it */}
      <span ref={probeRef} className={styles.probe} aria-hidden="true" />
      <span className={styles.live} aria-live="polite">
        {live}
      </span>
    </>
  )
}

/**
 * Absent on /radio, which has the full receiver, and whenever the radio is off — a switched-off
 * set has nothing to show and only covers the page. The radio itself is a child that unmounts in
 * both cases, so bringing it back mounts it fresh and its saved spot is applied again: hiding it by
 * returning null from one long-lived component would bring the section back without its
 * `left`/`top`, and a dragged radio would fall to the bottom of the page.
 */
export default function RadioDock() {
  const pathname = usePathname()
  const powered = useRadioStore((state) => state.powered)
  if (!powered) return null
  if (pathname === '/radio' || pathname?.startsWith('/radio/')) return null
  return <DockedRadio pathname={pathname} />
}
