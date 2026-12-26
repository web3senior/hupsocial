'use client'

/**
 * @file components/chat/useChatClock.js
 * @description One clock for every time in the chat that is told in words: "1m" under a line and
 * "Yesterday" above a day move on together, and nothing ticks while none of them is on screen.
 */

import { useSyncExternalStore } from 'react'

const TICK_MS = 30_000
const clock = { now: 0, timer: 0, listeners: new Set() }

const subscribe = (onTick) => {
  if (!clock.timer) {
    clock.now = Date.now()
    clock.timer = window.setInterval(() => {
      clock.now = Date.now()
      clock.listeners.forEach((listener) => listener())
    }, TICK_MS)
  }
  clock.listeners.add(onTick)
  return () => {
    clock.listeners.delete(onTick)
    if (clock.listeners.size) return
    window.clearInterval(clock.timer)
    clock.timer = 0
    clock.now = 0
  }
}

const read = () => {
  if (!clock.now) clock.now = Date.now()
  return clock.now
}

/** @returns {number} The time now in milliseconds, moved on every half minute. */
export default function useChatClock() {
  return useSyncExternalStore(subscribe, read, () => 0)
}
