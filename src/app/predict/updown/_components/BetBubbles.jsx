'use client'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { Rise } from 'cube-motion/react'
import { shortMoney } from './Amount'
import styles from './BetBubbles.module.scss'

// How long a tag stays up, how long its exit takes before it's dropped, and how many show at once
const SHOW_MS = 4_000
const LEAVE_MS = 600
const MAX_SHOWN = 6
// Bets older than this when the page first sees them are history, not news
const FRESH_MS = 45_000

/**
 * Live bets floating up the chart's edge: each new bet rises in as "+$3", green for Up and coral
 * for Down, pushes the earlier ones up, and leaves after a few seconds. Bets already on the page
 * when it loads stay quiet; only ones placed in the last few moments show.
 * @param {Object} props
 * @param {Array<{ key: string, up: boolean, amount: bigint, at: number }>} props.bets From useMarketBets.
 * @param {number|null} props.lyxUsd LYX price in dollars, for the label; LYX when unknown.
 */
export default function BetBubbles({ bets, lyxUsd }) {
  const seen = useRef(new Set())
  const timers = useRef([])
  const [bubbles, setBubbles] = useState([])

  useEffect(() => {
    const now = Date.now()
    const fresh = bets.filter((bet) => !seen.current.has(bet.key) && now - bet.at < FRESH_MS).reverse()
    for (const bet of bets) seen.current.add(bet.key)
    if (!fresh.length) return

    // Deferred: the bubbles are a side effect of the feed moving, not part of rendering it
    timers.current.push(
      setTimeout(() => {
        setBubbles((list) => {
          const next = [...list, ...fresh.map((bet) => ({ key: bet.key, up: bet.up, amount: bet.amount, show: true }))]
          // Past the cap, the oldest still showing leave early
          let extra = next.filter((bubble) => bubble.show).length - MAX_SHOWN
          return next.map((bubble) => (extra > 0 && bubble.show ? (extra--, { ...bubble, show: false }) : bubble))
        })
      }, 0)
    )
    for (const bet of fresh) {
      timers.current.push(setTimeout(() => setBubbles((list) => list.map((bubble) => (bubble.key === bet.key ? { ...bubble, show: false } : bubble))), SHOW_MS))
      timers.current.push(setTimeout(() => setBubbles((list) => list.filter((bubble) => bubble.key !== bet.key)), SHOW_MS + LEAVE_MS))
    }
  }, [bets])

  useEffect(() => {
    const pending = timers.current
    return () => pending.forEach(clearTimeout)
  }, [])

  return (
    <div className={styles.bubbles} aria-hidden="true">
      {bubbles.map((bubble) => (
        <Rise key={bubble.key} show={bubble.show} className={clsx(styles.bubble, styles[`bubble--${bubble.up ? 'up' : 'down'}`])}>
          + {shortMoney(bubble.amount, lyxUsd)}
        </Rise>
      ))}
    </div>
  )
}
