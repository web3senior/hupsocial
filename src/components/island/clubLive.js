/**
 * @file components/island/clubLive.js
 * @description The Hup Club's decks as this browser hears them from the presence server
 * (server/islandClub.mjs, by way of useIslandPresence): who's DJing, who's in line, and what's
 * playing. A small store outside React, read every frame by the music (clubSound) and the lights
 * (HupClub), and by the deck panel through `useClubLive`. The beat runs on the server's clock, so
 * the store also keeps how far this browser's clock is from it (`offset`, ms): every browser then
 * hears the same beat at the same moment, give or take the network.
 */

import { useSyncExternalStore } from 'react'
import { CLUB_DEFAULTS, TRACKS } from './clubTracks'

// How many of the server's clock readings to keep: the latest arrived fastest
const READINGS = 12

const quiet = () => ({ dj: null, until: 0, ...CLUB_DEFAULTS, from: 0, prev: CLUB_DEFAULTS.track, drop: null, b0: 0, t0: 0, line: [] })

/** The deck as last heard, and this browser's clock's distance behind the server's (ms). */
export const CLUB_LIVE = { state: quiet(), offset: 0 }
const readings = []
const listeners = new Set()

/** The server's word on the deck (a `club` message's `c`, or the welcome's `club`). */
export function takeClub(state) {
  if (!state || typeof state !== 'object' || !Number.isFinite(state.bpm) || !Number.isFinite(state.t0)) return
  // A reading arrives late by however long it travelled, never early: the highest is the truest
  if (Number.isFinite(state.now)) {
    readings.push(state.now - Date.now())
    if (readings.length > READINGS) readings.shift()
    CLUB_LIVE.offset = Math.max(...readings)
  }
  CLUB_LIVE.state = { ...quiet(), ...state, line: Array.isArray(state.line) ? state.line : [] }
  for (const listener of listeners) listener()
}

/** Back to the club playing on its own (the connection dropped). */
export function clearClub() {
  readings.length = 0
  CLUB_LIVE.offset = 0
  CLUB_LIVE.state = quiet()
  for (const listener of listeners) listener()
}

/** The server's time now, as best this browser can tell (ms). */
export const serverNow = () => Date.now() + CLUB_LIVE.offset

/** The beat at server time `at` (ms). */
export const beatAt = (at, state = CLUB_LIVE.state) => state.b0 + ((at - state.t0) * state.bpm) / 60_000

/** How far into the music now is, in beats: the dancers, lights and music all move on this. */
export const clubBeat = () => beatAt(serverNow())

/** The track playing at `beat` (a switch lands on the bar it was asked for). */
export const trackAt = (beat, state = CLUB_LIVE.state) => TRACKS[beat >= state.from ? state.track : state.prev] ?? TRACKS[0]

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
const read = () => CLUB_LIVE.state

/** The deck's state for React: re-renders when the server says it changed. */
export const useClubLive = () => useSyncExternalStore(subscribe, read, read)
