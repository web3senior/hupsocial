'use client'

/**
 * @file components/music/RecordDeck.jsx
 * @description A song as a record: its cover with the record half inside, which slides out and turns
 * while the song plays. A hand on the record holds the song, and turning it moves the song. All of
 * this is also in the controls under it, so the deck is hidden from screen readers and from Tab.
 */

import { useEffect, useId, useRef, useState } from 'react'
import clsx from 'clsx'
import { useReducedMotion } from '@/hooks/useReducedMotion'
import { hasOwnCover } from '@/lib/music/cover'
import SongCover from './SongCover'
import styles from './RecordDeck.module.scss'

// 33⅓ turns a minute
const TURN_MS = 1800
// From standing to full speed and back. One curve ends at exactly that speed, the other starts there
const RAMP_MS = 700
const RAMP_DEGREES = ((RAMP_MS / TURN_MS) * 360) / 2
const PICK_UP = 'cubic-bezier(0.333, 0, 0.667, 0.333)'
const RUN_OUT = 'cubic-bezier(0.333, 0.667, 0.667, 1)'

// Turns by hand from the first second of a song to its last
const HAND_TURNS = 6
// A press that moves less and is shorter than this is a tap
const TAP_PIXELS = 6
const TAP_MS = 250
// Closer to the middle than this, a finger has no direction to turn in
const MIDDLE_PIXELS = 14

const angleOf = (node) => Number.parseFloat(getComputedStyle(node).rotate) || 0

/** Stops the record at an angle. */
const stand = (node, angle) => {
  node.style.rotate = `${angle}deg`
  node.getAnimations().forEach((animation) => animation.cancel())
}

const spinUp = (node) => {
  const from = angleOf(node)
  const full = from + RAMP_DEGREES
  stand(node, from)
  node.animate({ rotate: [`${from}deg`, `${full}deg`] }, { duration: RAMP_MS, easing: PICK_UP })
  node.animate({ rotate: [`${full}deg`, `${full + 360}deg`] }, { duration: TURN_MS, delay: RAMP_MS, iterations: Infinity })
}

const runOut = (node) => {
  const from = angleOf(node)
  const end = from + RAMP_DEGREES
  stand(node, end)
  node.animate({ rotate: [`${from}deg`, `${end}deg`] }, { duration: RAMP_MS, easing: RUN_OUT })
}

/** Where a pointer is, seen from the middle of the record. */
const seenFrom = (middle, event) => {
  const x = event.clientX - middle.x
  const y = event.clientY - middle.y
  return { angle: (Math.atan2(y, x) * 180) / Math.PI, distance: Math.hypot(x, y) }
}

/**
 * @param {Object} props
 * @param {{ title: string, cover?: string | null, artist: { name: string, picture: string | null } }} props.song
 * @param {boolean} props.out Whether the record is out of its cover.
 * @param {boolean} props.playing
 * @param {number} props.progress 0 to 1, as last shown.
 * @param {() => number} props.read The same at this very moment.
 * @param {boolean} [props.priority] The cover loads at once.
 * @param {() => void} props.onPlay
 * @param {() => void} props.onPause
 * @param {() => void} props.onCover The cover was pressed while the record is out.
 * @param {(progress: number) => void} props.onHold The record is held here.
 * @param {(progress: number) => void} props.onLetGo
 */
export default function RecordDeck({ song, out, playing, progress, read, priority = false, onPlay, onPause, onCover, onHold, onLetGo }) {
  const disc = useRef(null)
  const turning = useRef(null)
  // The press under way, and whether the last one took hold of the record or was a tap
  const hand = useRef(null)
  const grabbed = useRef(false)
  const [held, setHeld] = useState(false)
  const ring = useId()
  const still = useReducedMotion()

  useEffect(() => {
    const node = turning.current
    if (held) return
    if (still) stand(node, angleOf(node))
    else if (playing) spinUp(node)
    else if (node.getAnimations().length) runOut(node)
  }, [playing, held, still])

  // A finger that has hold of the record turns it up and down too, where it would scroll the page
  useEffect(() => {
    const node = disc.current
    const keepPage = (event) => {
      if (hand.current && grabbed.current && event.cancelable) event.preventDefault()
    }
    node.addEventListener('touchmove', keepPage, { passive: false })
    return () => {
      node.removeEventListener('touchmove', keepPage)
      clearTimeout(hand.current?.timer)
    }
  }, [])

  const grab = () => {
    const holding = hand.current
    clearTimeout(holding.timer)
    grabbed.current = true
    holding.progress = read()
    holding.angle = angleOf(turning.current)
    stand(turning.current, holding.angle)
    setHeld(true)
    onHold(holding.progress)
  }

  const press = (event) => {
    grabbed.current = false
    if (event.button !== 0 || !out) return
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect()
    const middle = { x: left + width / 2, y: top + height / 2 }
    event.currentTarget.setPointerCapture(event.pointerId)
    hand.current = { middle, x: event.clientX, y: event.clientY, seen: seenFrom(middle, event).angle, timer: setTimeout(grab, TAP_MS) }
  }

  const move = (event) => {
    const holding = hand.current
    if (!holding) return
    if (!grabbed.current) {
      const x = Math.abs(event.clientX - holding.x)
      const y = Math.abs(event.clientY - holding.y)
      // A finger going up or down at once is on its way through the page
      if (Math.hypot(x, y) < TAP_PIXELS || (event.pointerType === 'touch' && y > x)) return
      grab()
    }
    const { angle, distance } = seenFrom(holding.middle, event)
    if (distance > MIDDLE_PIXELS) {
      // The short way round: from 179 to -179 degrees is 2, not 358
      const by = ((angle - holding.seen + 540) % 360) - 180
      const next = Math.min(1, Math.max(0, holding.progress + by / 360 / HAND_TURNS))
      holding.angle += (next - holding.progress) * HAND_TURNS * 360
      holding.progress = next
      turning.current.style.rotate = `${holding.angle}deg`
      onHold(next)
    }
    holding.seen = angle
  }

  const letGo = () => {
    const holding = hand.current
    hand.current = null
    if (!holding) return
    clearTimeout(holding.timer)
    if (!grabbed.current) return
    setHeld(false)
    onLetGo(holding.progress)
  }

  const tap = () => {
    // Letting go of the record is a click too
    if (grabbed.current) return
    if (playing) onPause()
    else onPlay()
  }

  return (
    <div className={clsx(styles.deck, out && styles['deck--out'], playing && styles['deck--playing'], held && styles['deck--held'])} style={{ '--share': progress }} aria-hidden="true">
      <div ref={disc} className={styles.deck__disc} onPointerDown={press} onPointerMove={move} onPointerUp={letGo} onPointerCancel={letGo} onClick={tap}>
        <div ref={turning} className={styles.deck__turning}>
          <svg viewBox="0 0 100 100">
            <circle className={styles.deck__label} cx="50" cy="50" r="19" />
            <circle className={styles.deck__heart} cx="50" cy="50" r="10" />
            <path id={ring} d="M50 37.4a12.6 12.6 0 1 1-.01 0" fill="none" />
            <text className={styles.deck__words}>
              <textPath href={`#${ring}`} textLength="77" lengthAdjust="spacingAndGlyphs">
                {`${song.title} • ${song.artist.name} •`}
              </textPath>
            </text>
            <circle className={styles.deck__hole} cx="50" cy="50" r="1.7" />
          </svg>
        </div>
        <div className={styles.deck__shine} />
      </div>

      <div className={styles.deck__cover} onClick={out ? onCover : onPlay}>
        <SongCover song={song} large eager={priority} className={styles.deck__art} />
        {!hasOwnCover(song) && <span className={styles.deck__name}>{song.artist.name}</span>}
      </div>

      <svg className={styles.deck__arm} viewBox="0 0 100 100">
        <circle className={styles.deck__base} cx="111" cy="11" r="6.5" />
        <path className={styles.deck__tube} d="M111 4V50Q111 57 109 62" />
        <rect className={styles.deck__weight} x="108.4" y="0" width="5.2" height="6.5" rx="1.4" />
        <rect className={styles.deck__head} x="103.6" y="60.5" width="5.4" height="11" rx="1.4" transform="rotate(22 108 62)" />
        <circle className={styles.deck__joint} cx="111" cy="11" r="2.6" />
      </svg>
    </div>
  )
}
