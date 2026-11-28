'use client'

import { useEffect, useRef, useState } from 'react'
import { gameById } from '@/config/games'
import MiniGameShell, { TimeBar } from '../../_components/MiniGameShell'
import styles from './OddOne.module.scss'

const TOTAL_MS = 40_000
const MISS_MS = 3_000
const game = gameById('odd-one')

/**
 * One round: an n by n grid of one shade with a single tile a little lighter or darker. The grid
 * grows and the difference shrinks with every round cleared.
 */
const roundFor = (level) => {
  const size = Math.min(8, 2 + Math.floor(level / 2))
  const hue = Math.floor(Math.random() * 360)
  const saturation = 55 + Math.floor(Math.random() * 20)
  const lightness = 42 + Math.floor(Math.random() * 16)
  const delta = Math.max(2.5, 24 * 0.88 ** level) * (Math.random() < 0.5 ? -1 : 1)
  return {
    size,
    odd: Math.floor(Math.random() * size * size),
    base: `hsl(${hue} ${saturation}% ${lightness}%)`,
    shade: `hsl(${hue} ${saturation}% ${lightness + delta}%)`,
  }
}

function Board({ onEnd }) {
  const [level, setLevel] = useState(0)
  const [round, setRound] = useState(() => roundFor(0))
  const [left, setLeft] = useState(TOTAL_MS)
  const leftRef = useRef(TOTAL_MS)
  const levelRef = useRef(0)
  const endedRef = useRef(false)
  const gridRef = useRef(null)

  useEffect(() => {
    let frame = 0
    let last = performance.now()
    const step = (now) => {
      leftRef.current -= Math.min(100, now - last)
      last = now
      if (leftRef.current <= 0) {
        leftRef.current = 0
        setLeft(0)
        if (!endedRef.current) {
          endedRef.current = true
          onEnd(levelRef.current)
        }
        return
      }
      setLeft(leftRef.current)
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [onEnd])

  const tap = (index) => {
    if (endedRef.current) return
    if (index === round.odd) {
      levelRef.current += 1
      setLevel(levelRef.current)
      setRound(roundFor(levelRef.current))
      return
    }
    leftRef.current = Math.max(0, leftRef.current - MISS_MS)
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gridRef.current?.animate([{ translate: '0' }, { translate: '-6px 0' }, { translate: '6px 0' }, { translate: '-6px 0' }, { translate: '6px 0' }, { translate: '0' }], { duration: 320, easing: 'ease' })
    }
  }

  return (
    <div className={styles.game}>
      <div className={styles.hud}>
        <span className={styles.hud__level}>
          <small>Round</small>
          {level + 1}
        </span>
        <span className={styles.hud__time}>
          <small>Time</small>
          {Math.ceil(left / 1000)}s
        </span>
      </div>
      <TimeBar fraction={left / TOTAL_MS} />
      <div ref={gridRef} key={level} className={styles.grid} style={{ '--size': round.size }}>
        {Array.from({ length: round.size * round.size }, (_, index) => (
          <button
            key={index}
            type="button"
            className={styles.tile}
            style={{ '--tile': index === round.odd ? round.shade : round.base }}
            onPointerDown={(event) => {
              event.preventDefault()
              tap(index)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                tap(index)
              }
            }}
            aria-label={`Tile ${index + 1}`}
          />
        ))}
      </div>
    </div>
  )
}

export default function OddOne() {
  return (
    <MiniGameShell
      game={game}
      unit="rounds"
      rules={
        <>
          <p>
            One tile is a <strong>slightly different shade</strong>. Tap it.
          </p>
          <p>Every round the grid grows and the difference gets smaller. A wrong tap costs 3 seconds.</p>
          <p>You have 40 seconds. Your score is the rounds you clear.</p>
        </>
      }
      Board={Board}
    />
  )
}
