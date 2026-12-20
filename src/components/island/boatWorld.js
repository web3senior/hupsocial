/**
 * @file components/island/boatWorld.js
 * @description Boating on Hup Island: where each boat is tied up, where it can float and where
 * a rider can step off. Plain functions over terrain, shared by the Walker (your own boat), People
 * (everyone else's) and the tied-up boat by the pier. A boat goes anywhere the sea is deep enough,
 * under the bridges' arches too, but never under the low pier or a bridge's low ends, onto a beach or
 * past the edge of the world.
 */

import { MOORED, PIER, WORLD_RADIUS, deckAt, footingAt, heightAt } from './terrain'

// --- Settings ---

export const ROWBOAT = 'row'
export const JET_SKI = 'jetski'
/** Vessel ids presence will carry (the server checks the same shape). */
export const VESSELS = new Set([ROWBOAT, JET_SKI])
/** How deep the sea floor must be under any part of the hull for it to float, in metres. */
const DRAFT = -0.45
/** From the boat's middle to its bow (and stern), in metres: both ends must float too. */
export const HULL_HALF = 1.35
/** How close to the tied-up boat you must be to take it, in metres. */
export const BOARD_REACH = 3.6
/** How far from the boat's side a rower looks for somewhere to step off, in metres. */
const STEP_OFF = [1.4, 2.2, 3, 3.8]
/** How high a deck must be over the water to row under it: a bridge's arch is, the pier isn't. */
const HEADROOM = 1.9
/** From the boat's middle to either side, which must clear a deck too, in metres. */
const BEAM = 0.62
/** Highest a rower can climb out onto (a pier or bridge deck is 1.1 m up). */
const CLIMB = 1.6

// --- Water ---

/** Whether a hull's point can be at (x, z): deep enough water, inside the world, clear of moored ships. */
const floats = (x, z) =>
  Math.hypot(x, z) < WORLD_RADIUS - 2 &&
  heightAt(x, z) < DRAFT &&
  (deckAt(x, z) ?? Infinity) >= HEADROOM &&
  MOORED.every((ship) => Math.hypot(x - ship.x, z - ship.z) > ship.r)

/**
 * Whether a boat heading `facing` (a bearing: (sin f, cos f) is ahead) fits at (x, z): its middle,
 * bow, stern and both sides afloat, with room overhead.
 */
export function boatFits(x, z, facing) {
  const ax = Math.sin(facing) * HULL_HALF
  const az = Math.cos(facing) * HULL_HALF
  // Across the beam, either side of the middle
  const bx = (az / HULL_HALF) * BEAM
  const bz = (-ax / HULL_HALF) * BEAM
  return floats(x, z) && floats(x + ax, z + az) && floats(x - ax, z - az) && floats(x + bx, z + bz) && floats(x - bx, z - bz)
}

// Steering eases in with the handlebars. Keep enough authority to manoeuvre
// at the dock and widen the turning circle at full throttle.
function driveJetSki(boat, throttle, turn, boost, pace, dt) {
  const top = boost ? 11.3 : 7.1
  const target = throttle < 0 ? -2.35 * pace : throttle * top * pace
  const braking = boat.speed * throttle < 0
  const response = braking ? 6.5 : throttle ? 2.45 : 1.28
  boat.speed += (target - boat.speed) * (1 - Math.exp(-response * dt))
  const steer = boat.steer ?? 0
  boat.steer = steer + (turn - steer) * (1 - Math.exp(-10 * dt))
  const speed = Math.abs(boat.speed)
  const rate = 1.35 + 0.62 * Math.min(speed / 3, 1) - 0.7 * Math.min(speed / 11.3, 1)
  return boat.steer * rate
}

/** Drive either vessel using the same shoreline, bridge and mooring checks. */
export function advanceVessel(p, throttle, turn, boost, pace, delta) {
  const { boat } = p
  const jet = boat.vessel === JET_SKI
  const elapsed = Math.min(delta, 0.05)
  // Limit travel between hull checks, including during a speed mushroom.
  const steps = jet ? Math.max(1, Math.ceil(elapsed * 60)) : 1
  const dt = elapsed / steps
  for (let i = 0; i < steps; i++) {
    let steering
    if (jet) {
      steering = driveJetSki(boat, throttle, turn, boost, pace, dt)
    } else {
      const top = 3.2 * (boost ? 1.6 : 1) * pace
      const target = throttle < 0 ? -top / 2 : throttle * top
      boat.speed += (target - boat.speed) * (1 - Math.exp(-(throttle ? 1.4 : 0.6) * delta))
      steering = turn * 1.1
    }
    const facing = p.facing - steering * dt
    if (steering && boatFits(p.x, p.z, facing)) p.facing = facing
    const dx = Math.sin(p.facing) * boat.speed * dt
    const dz = Math.cos(p.facing) * boat.speed * dt
    // Test axes separately so a glancing hit can slide along the shore.
    if (boatFits(p.x + dx, p.z, p.facing)) p.x += dx
    else boat.speed *= 0.3
    if (boatFits(p.x, p.z + dz, p.facing)) p.z += dz
    else boat.speed *= 0.3
  }
}

// --- The tied-up boat ---

/**
 * Where the rowboat waits: alongside the pier a little way out, its bow pointing out to sea along
 * the pier. Found once from the terrain: the first spot along the pier (either side) where the whole
 * hull floats.
 */
export const DOCK = (() => {
  const dx = PIER.end.x - PIER.start.x
  const dz = PIER.end.z - PIER.start.z
  const length = Math.hypot(dx, dz)
  const along = { x: dx / length, z: dz / length }
  const facing = Math.atan2(along.x, along.z)
  for (const side of [1, -1]) {
    const across = { x: -along.z * side, z: along.x * side }
    for (let t = 6; t < length - 4; t += 1) {
      const x = PIER.start.x + along.x * t + across.x * (PIER.width / 2 + 1.5)
      const z = PIER.start.z + along.z * t + across.z * (PIER.width / 2 + 1.5)
      if (boatFits(x, z, facing)) return { x, z, facing }
    }
  }
  return { x: PIER.end.x, z: PIER.end.z, facing }
})()

/** Alongside the same pier, with enough separation for both vessels to launch. */
export const JET_DOCK = {
  x: DOCK.x + Math.sin(DOCK.facing) * 5,
  z: DOCK.z + Math.cos(DOCK.facing) * 5,
  facing: DOCK.facing,
}

export function dockStateAt(x, z) {
  const row = Math.hypot(x - DOCK.x, z - DOCK.z)
  const jet = Math.hypot(x - JET_DOCK.x, z - JET_DOCK.z)
  if (Math.min(row, jet) > BOARD_REACH) return null
  return jet < row ? 'jetdock' : 'dock'
}

/** Where someone getting into the tied-up boat sits: its spot, heading. */
export const boardAt = (vessel) => vessel === JET_SKI ? JET_DOCK : DOCK

// --- Getting out ---

/**
 * The nearest place a rower at (x, z) can step off onto: a beach, the shallows or a deck within reach
 * and not too high to climb. `{ x, z, y }`, or null out at sea (they jump in and swim instead).
 */
export function landingNear(x, z) {
  for (const reach of STEP_OFF) {
    let best = null
    for (let k = 0; k < 16; k++) {
      const angle = (k / 16) * Math.PI * 2
      const px = x + Math.sin(angle) * reach
      const pz = z + Math.cos(angle) * reach
      const footing = footingAt(px, pz)
      if (!footing || footing.swim || footing.y > CLIMB) continue
      // The driest footing wins: a deck or the beach before the shallows
      if (!best || footing.y > best.y) best = { x: px, z: pz, y: footing.y }
    }
    if (best) return best
  }
  return null
}
