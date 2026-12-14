/**
 * @file components/island/coveDanger.js
 * @description Your hearts round Skull Cove, the pirates' island. The guards' muskets and the fort's
 * cannons (PirateGuards) call `hurt`: a heart goes and a knock is queued for the Walker to throw you
 * back with. Out of trouble for a while, hearts come back one at a time. With none left you've
 * been run off the island: `onSunk` listeners (IslandWorld) wash you up by the pier and `restore`
 * the hearts. Nothing you own is ever lost. This all happens on your own screen only.
 */

import { useSyncExternalStore } from 'react'

/** How many hearts you have. */
export const HEARTS = 3
/** Seconds without a hit before hearts start coming back, and then between each one. */
const HEAL_AFTER = 6
const HEAL_EVERY = 4
/** Seconds after a hit (or washing up) when nothing can hurt you again. */
const GRACE = 1.5

const now = () => performance.now() / 1000

const state = { hearts: HEARTS, near: false, hitAt: -Infinity, healedAt: -Infinity, hits: 0 }
let snapshot = { hearts: HEARTS, near: false, hits: 0, fresh: false }
const listeners = new Set()
const sunkListeners = new Set()
const knocks = []

const emit = () => {
  snapshot = { hearts: state.hearts, near: state.near, hits: state.hits, fresh: now() - state.hitAt < 0.5 }
  listeners.forEach((listener) => listener())
}

/**
 * A hit: a heart goes and you're knocked `power` metres a second along (dirX, dirZ), a map direction.
 * The last heart going runs you off the island.
 */
export function hurt(dirX, dirZ, power) {
  if (state.hearts <= 0 || now() - state.hitAt < GRACE) return
  state.hearts -= 1
  state.hits += 1
  state.hitAt = now()
  const length = Math.hypot(dirX, dirZ) || 1
  knocks.push({ x: dirX / length, z: dirZ / length, power })
  emit()
  if (state.hearts === 0) sunkListeners.forEach((listener) => listener())
}

/** The next knock for the Walker to throw you with, or null. */
export const takeKnock = () => knocks.shift() ?? null

/** Called every frame by the guards: whether you're near the cove, and hearts healing back. */
export function tickDanger(near) {
  let changed = near !== state.near
  state.near = near
  const time = now()
  if (state.hearts > 0 && state.hearts < HEARTS && time - state.hitAt > HEAL_AFTER && time - state.healedAt > HEAL_EVERY) {
    state.hearts += 1
    state.healedAt = time
    changed = true
  }
  if (changed) emit()
}

/** All hearts back (after washing up by the pier). */
export function restore() {
  state.hearts = HEARTS
  state.hitAt = now()
  knocks.length = 0
  emit()
}

/** Calls `listener` when your last heart goes; returns the unsubscribe. */
export function onSunk(listener) {
  sunkListeners.add(listener)
  return () => sunkListeners.delete(listener)
}

const subscribe = (listener) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** `{ hearts, near, hits, fresh }` (`fresh`: this update is a hit just now), kept current. */
export const useCoveDanger = () => useSyncExternalStore(subscribe, () => snapshot, () => snapshot)
