'use client'

import { useSyncExternalStore } from 'react'

// One clock per tick rate for the whole page, after hupsocial's chat clock: rendering stays pure
// (React forbids reading Date.now() there), and every figure that counts back from "now" moves on
// together. 0 on the server, where there is no "now" worth rendering.
const readNow = () => Math.floor(Date.now() / 1000)
const serverSnapshot = () => 0

function createClock(tickMs) {
  const clock = { now: 0, timer: 0, listeners: new Set() }

  const subscribe = (onTick) => {
    if (!clock.timer) {
      clock.now = readNow()
      clock.timer = window.setInterval(() => {
        clock.now = readNow()
        clock.listeners.forEach((listener) => listener())
      }, tickMs)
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

  return { subscribe, snapshot: () => clock.now || readNow() }
}

const minuteClock = createClock(60_000)
const secondClock = createClock(1_000)

/** @returns {number} unix seconds, refreshed every minute */
export function useNow() {
  return useSyncExternalStore(minuteClock.subscribe, minuteClock.snapshot, serverSnapshot)
}

/** @returns {number} unix seconds, refreshed every second: for countdowns that show seconds */
export function useLiveNow() {
  return useSyncExternalStore(secondClock.subscribe, secondClock.snapshot, serverSnapshot)
}
