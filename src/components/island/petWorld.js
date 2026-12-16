/**
 * @file components/island/petWorld.js
 * @description What the pets' brains in the presence server (server/islandPets.mjs) and the page
 * (Pets, PetCard) agree on: where a pet may walk, where each rests on its home island, how fast it
 * goes and what it can be doing. Pure, and loaded by plain Node too, so imports carry their file
 * extension. The breeds and limits are config/islandPets.js's.
 */

import { PLOTS, PLOT_RADIUS, groundAt, insideSolid, volcanoRadius } from './terrain.js'

/** How fast a pet goes at each gait, in metres a second: a trot keeps up with a walk, a run nearly with a run. */
export const PET_SPEED = { walk: 1.6, trot: 4.6, run: 9.4 }

/**
 * What a pet can be doing; the page plays each. walk, trot and run are its
 * gaits; listen is standing with its head on one side; beg is sitting up on its haunches.
 */
export const PET_ACTS = ['stand', 'walk', 'trot', 'run', 'sit', 'lie', 'sleep', 'sniff', 'dig', 'beg', 'eat', 'roll', 'spin', 'bark', 'listen']

/** How close you need to be for a pet to come over when you call, pet it or throw its ball. */
export const PET_CALL_RANGE = 30

/**
 * Whether a pet may stand at (x, z): dry land, a bridge, the pier or a deck, anywhere its owner
 * walks, but not the sea, the volcano's steep cone or the island's solid things.
 */
export const petGround = (x, z) => {
  const ground = groundAt(x, z)
  return ground !== undefined && ground > -0.3 && volcanoRadius(x, z) > 0.6 && !insideSolid(x, z, 0.4)
}

/** A mini island by number, or null. */
export const plotById = (id) => PLOTS[Number(id) - 1] ?? null

/** Whether (x, z) is on a pet's home island (`plot`), a little in from its shore. */
export const onHome = (plot, x, z) => Math.hypot(x - plot.x, z - plot.z) < PLOT_RADIUS - 1.6 && petGround(x, z)

/**
 * Where a pet rests on its home island: round its middle, each of its owner's pets (`index`) at its
 * own spot, and on its ground (an owner's decorations aren't known here, so it keeps near the middle).
 */
export function petHomeSpot(plot, index = 0) {
  for (let tries = 0; tries < 12; tries++) {
    const angle = index * 2.4 + plot.id * 0.7 + tries * 0.55
    const r = 1.4 + (index % 4) * 0.8 + tries * 0.15
    const spot = { x: plot.x + Math.cos(angle) * r, z: plot.z + Math.sin(angle) * r }
    if (onHome(plot, spot.x, spot.z)) return spot
  }
  return { x: plot.x, z: plot.z }
}

/** The feelings that float up over a pet. */
export const PET_FEELINGS = { heart: '❤️', bone: '🦴', ball: '🎾', huh: '❓', joy: '✨', paw: '🐾' }

/** Seconds a thrown ball is in the air (the server waits as long before the pet can catch it). */
export const PET_BALL_FLIGHT = 0.9
