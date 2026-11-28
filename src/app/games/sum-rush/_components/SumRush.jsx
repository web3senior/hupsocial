'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { gameById } from '@/config/games'
import MiniGameShell, { TimeBar } from '../../_components/MiniGameShell'
import styles from './SumRush.module.scss'

const TILES = 16
const START_MS = 30_000
const MAX_MS = 30_000
const MISS_MS = 2_000
const game = gameById('sum-rush')

let nextId = 0
const tile = () => ({ id: (nextId += 1), value: 1 + Math.floor(Math.random() * 9) })

/** A target some 2 to 4 tiles on the board add up to, so every target can be made. */
const targetFor = (tiles, score) => {
  const most = score < 15 ? 3 : 4
  const count = 2 + Math.floor(Math.random() * (most - 1))
  const picks = [...tiles.keys()].sort(() => Math.random() - 0.5).slice(0, count)
  return picks.reduce((sum, index) => sum + tiles[index].value, 0)
}

const freshBoard = () => {
  const tiles = Array.from({ length: TILES }, tile)
  return { tiles, target: targetFor(tiles, 0) }
}

/**
 * The board: tap tiles until they add up to the target. Each tile in a made sum is a point and
 * buys back time; going over the target clears the pick and costs time. The clock drains a little
 * faster as the score climbs.
 */
function Board({ onEnd }) {
  const [board, setBoard] = useState(freshBoard)
  const [picked, setPicked] = useState([])
  const [score, setScore] = useState(0)
  const [left, setLeft] = useState(START_MS)
  const [flash, setFlash] = useState(null)
  const leftRef = useRef(START_MS)
  const scoreRef = useRef(0)
  const endedRef = useRef(false)
  const gridRef = useRef(null)
  // Taps read and write these, not render state: two taps inside one frame must both count
  const boardRef = useRef(board)
  const pickedRef = useRef([])

  useEffect(() => {
    let frame = 0
    let last = performance.now()
    const step = (now) => {
      const dt = Math.min(100, now - last)
      last = now
      leftRef.current -= dt * (1 + scoreRef.current / 150)
      if (leftRef.current <= 0) {
        leftRef.current = 0
        setLeft(0)
        if (!endedRef.current) {
          endedRef.current = true
          onEnd(scoreRef.current)
        }
        return
      }
      setLeft(leftRef.current)
      frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [onEnd])

  const show = (kind) => {
    setFlash({ kind })
    // A shake on the grid itself: remounting it to replay a CSS animation would re-pop every tile
    if (kind === 'miss' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gridRef.current?.animate([{ translate: '0' }, { translate: '-6px 0' }, { translate: '6px 0' }, { translate: '-6px 0' }, { translate: '6px 0' }, { translate: '0' }], { duration: 320, easing: 'ease' })
    }
  }

  const tap = (index) => {
    if (endedRef.current) return
    const current = boardRef.current
    const chosen = pickedRef.current
    const next = chosen.includes(index) ? chosen.filter((entry) => entry !== index) : [...chosen, index]
    const sum = next.reduce((total, entry) => total + current.tiles[entry].value, 0)
    const pick = (list) => {
      pickedRef.current = list
      setPicked(list)
    }
    if (sum === current.target) {
      const gained = next.length
      const tiles = current.tiles.map((entry, position) => (next.includes(position) ? tile() : entry))
      scoreRef.current += gained
      setScore(scoreRef.current)
      leftRef.current = Math.min(MAX_MS, leftRef.current + 1000 + gained * 600)
      boardRef.current = { tiles, target: targetFor(tiles, scoreRef.current) }
      setBoard(boardRef.current)
      pick([])
      show('hit')
      return
    }
    if (sum > current.target) {
      leftRef.current = Math.max(0, leftRef.current - MISS_MS)
      pick([])
      show('miss')
      return
    }
    pick(next)
  }

  const sum = picked.reduce((total, entry) => total + board.tiles[entry].value, 0)

  return (
    <div className={styles.game}>
      <div className={styles.hud}>
        <span className={styles.hud__score}>
          <small>Score</small>
          {score}
        </span>
        <span key={board.target} className={clsx(styles.hud__target, flash?.kind === 'hit' && styles['hud__target--hit'])}>
          <small>Make</small>
          {board.target}
        </span>
        <span className={styles.hud__sum}>
          <small>Picked</small>
          {sum}
        </span>
      </div>
      <TimeBar fraction={left / MAX_MS} />
      <div ref={gridRef} className={styles.grid}>
        {board.tiles.map((entry, index) => (
          <button
            key={entry.id}
            type="button"
            className={clsx(styles.tile, picked.includes(index) && styles['tile--picked'])}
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
            aria-pressed={picked.includes(index)}
          >
            {entry.value}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function SumRush() {
  return (
    <MiniGameShell
      game={game}
      rules={
        <>
          <p>
            <strong>Tap tiles</strong> until they add up to the number under <strong>Make</strong>.
          </p>
          <p>Every tile in a sum is a point and adds time. Go over the target and you lose 2 seconds.</p>
          <p>The clock speeds up as your score climbs.</p>
        </>
      }
      Board={Board}
    />
  )
}
