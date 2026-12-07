/**
 * @file components/island/dogWorld.js
 * @description Coco, Hup Island's dog: what his brain in the presence server
 * (server/islandDog.mjs) and the page (IslandDog, DogCard) agree on. His name, where his kennel
 * stands, the ground he keeps to, what he can be doing, the feelings he shows and his limits.
 * Pure, and loaded by plain Node too, so imports carry their file extension.
 */

import { groundAt, insideSolid, mainInland, volcanoRadius } from './terrain.js'

export const DOG_NAME = 'Coco'
// Her own Universal Profile on LUKSO: her picture and the profile her card links to
export const DOG_PROFILE = '0x2216CE1c81037ebDb6EEe8aC770cA8c15A0B9E12'
/** His id wherever people's ids go: speech bubbles, emotes, who he's looking at. */
export const DOG_ID = 'dog'

/**
 * His kennel: on the grass just up from where visitors arrive, its door turned towards them.
 * Facing is a bearing, like a walker's: (sin f, cos f) is ahead.
 */
export const DOG_HOME = { x: -5.2, z: 46.7, facing: 0.33 }

/** A point given in the kennel's own frame (+z out of its door, +x to its left as you face it). */
export const dogHomeAt = (x, z) => {
  const { facing } = DOG_HOME
  return {
    x: DOG_HOME.x + x * Math.cos(facing) + z * Math.sin(facing),
    z: DOG_HOME.z - x * Math.sin(facing) + z * Math.cos(facing),
  }
}

/** Where he naps (on the grass before his door) and where his food bowl stands. */
export const DOG_BED = dogHomeAt(0, 1.25)
export const DOG_BOWL = dogHomeAt(1.15, 0.75)

/**
 * Whether Coco may stand at (x, z): the main island's dry land, sand included, but not out on
 * the bridges, the mini islands people own, the sea, the volcano's steep cone or the island's solid
 * things (the waterfall, its pool and the statue).
 */
export const dogGround = (x, z) => mainInland(x, z) > 1.2 && volcanoRadius(x, z) > 0.7 && !insideSolid(x, z, 0.45) && groundAt(x, z) !== undefined

/**
 * How fast he goes at each gait, in metres a second. A walker strolls at 4.2 and runs at over 9,
 * so his trot keeps up with a walk and his run nearly with a run.
 */
export const DOG_SPEED = { walk: 1.6, trot: 4.4, run: 9 }

/**
 * What he can be doing; the page plays each. walk, trot and run are his gaits; listen is standing
 * with his head on one side; beg is sitting up on his haunches.
 */
export const DOG_ACTS = ['stand', 'walk', 'trot', 'run', 'sit', 'lie', 'sleep', 'sniff', 'dig', 'beg', 'eat', 'roll', 'spin', 'bark', 'listen']

/** Feelings that float up over him, like a walker's emotes. */
export const DOG_FEELINGS = { heart: '❤️', bone: '🦴', ball: '🎾', huh: '❓', joy: '✨', paw: '🐾' }

/** How close you need to be for him to come over when you call, pet him or throw his ball. */
export const DOG_CALL_RANGE = 30
/** Treats each signed-in islander may give him a day (UTC). */
export const DOG_TREATS_PER_DAY = 5
/** Seconds his ball is in the air. */
export const BALL_FLIGHT = 0.9

/** His fondness for someone (0-100) as hearts out of five. */
export const dogHearts = (affection) => Math.max(0, Math.min(5, Math.ceil(affection / 20)))

/** How he feels about someone, in a word or two, from his fondness. */
export const dogFondness = (affection) =>
  affection >= 80 ? 'Best friends' : affection >= 60 ? 'Close friends' : affection >= 40 ? 'Friends' : affection >= 20 ? 'Getting to know you' : affection > 0 ? 'Just met' : 'Hasn’t met you yet'

// --- Her food bowl: the credit her AI chats run on ---

/**
 * Treat packs anyone signed in can buy for her, paid like islands (lib/islandShop). The money
 * fills her food bowl (her AI credit) and the treats are the buyer's to give, after the free ones.
 */
export const DOG_TREAT_PACKS = {
  small: { id: 'small', treats: 10, priceUsd: 1 },
  big: { id: 'big', treats: 30, priceUsd: 2.5 },
}
/** A bowl holding this much (USD) shows as full. */
export const DOG_BOWL_FULL_USD = 5
/** How full her bowl looks (0 to 1). */
export const dogBowlLevel = (usd) => Math.max(0, Math.min(1, usd / DOG_BOWL_FULL_USD))
