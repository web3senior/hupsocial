'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { VOICE_NAME } from '@/config/voiceCommands'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import useStoredChoice from '@/hooks/useStoredChoice'
import { unlockSpeech } from '@/lib/voice/speech'
import { useVoiceStore } from '@/stores/useVoiceStore'
import DotSphere from './DotSphere'
import styles from './VoiceSphere.module.scss'

// A press held this long without moving is talking; a shorter one is a tap
const HOLD_MS = 220
// How far a press travels before it is a drag. Further while talking, when a finger wanders by itself
const DRAG_PX = 6
const DRAG_WHILE_TALKING_PX = 32
const KEY_STEP = 15
// Gap kept to every edge of the window
const EDGE = 12
// Dropped this close to its own corner, it settles back into it
const SNAP_PX = 56
// The click that ends a press comes right after it; any other click is a keyboard or a screen reader
const CLICK_MS = 500

const ARROWS = { ArrowLeft: [-1, 0, 'left'], ArrowRight: [1, 0, 'right'], ArrowUp: [0, -1, 'up'], ArrowDown: [0, 1, 'down'] }
const TALK = `Talk to ${VOICE_NAME}`
const LABELS = { idle: TALK, listening: 'Stop listening', thinking: TALK, speaking: 'Stop speaking' }

// --- Where it sits ---

/* The room the sphere can move in. The stylesheet knows how much the phone's tab bar takes */
const roomFor = (element) => ({
  width: document.documentElement.clientWidth - element.offsetWidth,
  height: window.innerHeight - element.offsetHeight,
  tabBar: parseFloat(getComputedStyle(element).scrollMarginBottom) || 0,
})

/* Every way of moving it goes through here, so it can always be reached */
const clamp = (element, x, y) => {
  const { width, height, tabBar } = roomFor(element)
  const keep = (value, max) => Math.round(Math.max(EDGE, Math.min(value, max - EDGE)))
  return { x: keep(x, width), y: keep(y, height - tabBar) }
}

/* Saved against the nearest edges, so it keeps its gap to them when the window changes size */
const toAnchor = (element, { x, y }) => {
  const { width, height } = roomFor(element)
  return {
    h: x <= width / 2 ? 'left' : 'right',
    dx: Math.round(Math.min(x, width - x)),
    v: y <= height / 2 ? 'top' : 'bottom',
    dy: Math.round(Math.min(y, height - y)),
  }
}

const fromAnchor = (element, { h, dx, v, dy }) => {
  const { width, height } = roomFor(element)
  return clamp(element, h === 'left' ? dx : width - dx, v === 'top' ? dy : height - dy)
}

/* A spot takes it out of the floating column; none puts it back */
const place = (element, spot) =>
  Object.assign(element.style, spot ? { position: 'fixed', left: `${spot.x}px`, top: `${spot.y}px` } : { position: '', left: '', top: '' })

/**
 * The voice assistant's button: a ball of dots that can be left anywhere in the window.
 * Hold it to talk, tap it to start and stop, drag it or use the arrow keys to move it.
 * @param {Object} props
 * @param {React.RefObject} props.sphereRef The button, for whatever is placed beside it.
 * @param {'idle'|'listening'|'thinking'|'speaking'} props.mood
 * @param {string} props.heard The words so far; the dots move with them.
 * @param {Function} props.onTap
 * @param {Function} props.onHold A press became talking.
 * @param {Function} props.onRelease That press ended.
 * @param {Function} props.onCancel That press turned out to be a drag, before anything was said.
 * @param {Function} props.onMove It is somewhere else now.
 */
export default function VoiceSphere({ sphereRef, mood, heard, onTap, onHold, onRelease, onCancel, onMove }) {
  const position = useVoiceStore((state) => state.position)
  const setPosition = useVoiceStore((state) => state.setPosition)
  const [motion] = useStoredChoice('voice-dots', ['moving', 'still'])
  const reducesMotion = useReducedMotion()
  const [isDragging, setIsDragging] = useState(false)
  const [announcement, setAnnouncement] = useState('')
  const pressRef = useRef(null)
  const releasedAtRef = useRef(-CLICK_MS)

  const handleMove = useEffectEvent(() => onMove())

  // Before paint, so a saved place never shows up a frame late
  useLayoutEffect(() => {
    const settle = () => {
      const sphere = sphereRef.current
      place(sphere, position && fromAnchor(sphere, position))
      handleMove()
    }
    settle()
    window.addEventListener('resize', settle)
    return () => window.removeEventListener('resize', settle)
  }, [position, sphereRef])

  // Left to itself the browser drags the link or picture the sphere just moved off, and ends the press
  useEffect(() => {
    const keepPress = (event) => {
      if (pressRef.current) event.preventDefault()
    }
    window.addEventListener('dragstart', keepPress, true)
    return () => window.removeEventListener('dragstart', keepPress, true)
  }, [])

  const announce = (message) => {
    setAnnouncement(message)
    setTimeout(() => setAnnouncement(''), 1000)
  }

  const drop = (spot) => {
    const sphere = sphereRef.current
    const hit = document.elementFromPoint(spot.x + sphere.offsetWidth / 2, spot.y + sphere.offsetHeight / 2)
    place(sphere, null)
    const home = sphere.getBoundingClientRect()
    // Under the chat it could not be picked up again, so that sends it home too
    const goesHome = Math.hypot(spot.x - home.x, spot.y - home.y) < SNAP_PX || !sphere.contains(hit)
    if (!goesHome) place(sphere, spot)
    setPosition(goesHome ? null : toAnchor(sphere, spot))
    announce(goesHome ? 'Back in its corner' : 'Moved')
    onMove()
    if (!goesHome || reducesMotion) return
    // Only the dots glide home: the button is already there for whatever is placed beside it
    const from = `${spot.x - home.x}px ${spot.y - home.y}px`
    sphere.firstElementChild.animate([{ translate: from }, { translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(0.2, 0, 0, 1)' })
  }

  // --- Presses ---

  const handlePointerDown = (event) => {
    if (event.button !== 0) return
    const { left, top } = event.currentTarget.getBoundingClientRect()
    event.currentTarget.setPointerCapture(event.pointerId)
    const press = { x: event.clientX, y: event.clientY, left, top, isTalking: false, spot: null }
    pressRef.current = press
    if (mood === 'listening') return
    press.timer = setTimeout(() => {
      press.isTalking = true
      onHold()
    }, HOLD_MS)
  }

  const handlePointerMove = (event) => {
    const press = pressRef.current
    if (!press) return
    const dx = event.clientX - press.x
    const dy = event.clientY - press.y
    if (!press.spot) {
      if (press.isTalking && heard) return
      if (Math.hypot(dx, dy) < (press.isTalking ? DRAG_WHILE_TALKING_PX : DRAG_PX)) return
      clearTimeout(press.timer)
      if (press.isTalking) onCancel()
      setIsDragging(true)
    }
    // Straight to the element while it moves; the store only hears where it ends up
    press.spot = clamp(sphereRef.current, press.left + dx, press.top + dy)
    place(sphereRef.current, press.spot)
    onMove()
  }

  // Capture is lost however the press ends
  const handleLostPointerCapture = (event) => {
    const press = pressRef.current
    pressRef.current = null
    releasedAtRef.current = event.timeStamp
    if (!press) return
    clearTimeout(press.timer)
    if (press.spot) {
      setIsDragging(false)
      drop(press.spot)
    } else if (press.isTalking) onRelease()
    else onTap()
  }

  // The system took the pointer (a gesture, a call): that is no tap
  const handlePointerCancel = () => {
    const press = pressRef.current
    if (!press || press.spot || press.isTalking) return
    clearTimeout(press.timer)
    pressRef.current = null
  }

  const handleKeyDown = (event) => {
    const arrow = ARROWS[event.key]
    if (!arrow || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    const [right, down, direction] = arrow
    const sphere = event.currentTarget
    const { left, top } = sphere.getBoundingClientRect()
    setPosition(toAnchor(sphere, clamp(sphere, left + right * KEY_STEP, top + down * KEY_STEP)))
    announce(`Moved ${direction}`)
  }

  return (
    <>
      <button
        ref={sphereRef}
        type="button"
        className={clsx(styles.sphere, isDragging && styles['sphere--dragging'])}
        aria-label={LABELS[mood]}
        aria-keyshortcuts="Alt+V"
        title={`${VOICE_NAME}: hold to talk (Alt+V). Drag or use the arrow keys to move.`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerCancel={handlePointerCancel}
        onLostPointerCapture={handleLostPointerCapture}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => event.preventDefault()}
        onClick={(event) => {
          unlockSpeech()
          if (event.timeStamp - releasedAtRef.current > CLICK_MS) onTap()
        }}
      >
        <DotSphere
          className={styles.sphere__dots}
          mood={mood}
          beat={mood === 'listening' ? heard : ''}
          isStill={reducesMotion || motion === 'still'}
        />
      </button>
      <span className={styles.sphere__live} aria-live="polite">
        {announcement}
      </span>
    </>
  )
}
