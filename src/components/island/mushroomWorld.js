/**
 * @file components/island/mushroomWorld.js
 * @description Hup Island's magic mushrooms, the parts the presence server (server/islandPresence.mjs)
 * and the page agree on: where the patches are, how close you must stand to eat one, how long a
 * patch takes to regrow for you, and what a bite can do. Some are magic (shrink, grow, float, zoom,
 * glow), some are poison (dizzy, queasy, sleepy, hiccups, topsy-turvy); which one you get is rolled
 * on the server the moment you eat, never here. Every effect is a short, harmless show everyone
 * on the island sees. Pure, and loaded by plain Node too, so imports carry their file extension.
 */

import { islandProps } from './terrain.js'

// --- Patches ---

let patches = null
/** The meadows' mushroom patches ({ x, z, turn }), the same ones Scenery draws. */
export const mushroomPatches = () => (patches ??= islandProps().mushrooms)

/** How close (metres) to a patch's middle you must stand to eat from it. */
export const MUSHROOM_REACH = 1.6

/**
 * The patch you're standing at (its index), or -1. `slack` widens the reach, for the server, whose
 * idea of where you stand is a moment behind yours.
 */
export function patchAt(x, z, slack = 0) {
  let best = -1
  let bestGap = MUSHROOM_REACH + slack
  mushroomPatches().forEach((patch, i) => {
    const gap = Math.hypot(patch.x - x, patch.z - z)
    if (gap <= bestGap) {
      best = i
      bestGap = gap
    }
  })
  return best
}

/** How long a patch you ate from stays bare for you, so a bite sends you looking for the next one. */
export const PATCH_REGROW_SECONDS = 180

// --- Effects ---

/**
 * What a bite can do: `kind` magic or poison, `weight` its share of the roll, `seconds` how long it
 * lasts, `note` what you're told. The rest shapes it: `scale` the figure's size, `speed` walking
 * pace, `jump` and `gravity` the jump, `wobble` steers you off course, `reverse` swaps the
 * controls, `sway` rocks the figure, `doze` nods it off, `hiccup` makes it hop, `aura` the glow
 * round it ('rainbow' cycles through every colour).
 */
export const MUSHROOM_EFFECTS = [
  { id: 'tiny', kind: 'magic', name: 'Fairy size', emoji: '🧚', weight: 13, seconds: 30, note: 'Magic! You shrank to fairy size', scale: 0.45, speed: 0.85 },
  { id: 'giant', kind: 'magic', name: 'Giant', emoji: '🦕', weight: 11, seconds: 30, note: 'Magic! You grew into a giant', scale: 1.8, speed: 1.2, jump: 1.25 },
  { id: 'float', kind: 'magic', name: 'Moon jump', emoji: '🎈', weight: 12, seconds: 35, note: 'Magic! Light as a balloon: try jumping', gravity: 0.3 },
  { id: 'zoom', kind: 'magic', name: 'Zoomies', emoji: '⚡', weight: 12, seconds: 25, note: 'Magic! Zoomies: you’re super fast', speed: 1.9 },
  { id: 'glow', kind: 'magic', name: 'Rainbow glow', emoji: '🌈', weight: 12, seconds: 45, note: 'Magic! You’re glowing every colour', aura: 'rainbow' },
  { id: 'dizzy', kind: 'poison', name: 'Dizzy', emoji: '💫', weight: 9, seconds: 25, note: 'Poison! The world is spinning…', wobble: 1, sway: 1 },
  { id: 'queasy', kind: 'poison', name: 'Queasy', emoji: '🤢', weight: 8, seconds: 25, note: 'Poison! You feel green and slow', speed: 0.55, aura: '#7dff6a' },
  { id: 'sleepy', kind: 'poison', name: 'Sleepy', emoji: '🥱', weight: 8, seconds: 25, note: 'Poison! So… very… sleepy…', speed: 0.4, doze: 0.75 },
  { id: 'hiccups', kind: 'poison', name: 'Hiccups', emoji: '🫧', weight: 8, seconds: 25, note: 'Poison! Hic! You’ve got the hiccups', hiccup: 1 },
  { id: 'topsy', kind: 'poison', name: 'Topsy-turvy', emoji: '🙃', weight: 7, seconds: 20, note: 'Poison! Topsy-turvy: your controls are backwards', reverse: true },
]

/** An effect by id, or null. */
export const findMushroomEffect = (id) => MUSHROOM_EFFECTS.find((effect) => effect.id === id) ?? null

/** The sum of every effect's weight: a roll is a whole number below it. */
export const MUSHROOM_WEIGHT = MUSHROOM_EFFECTS.reduce((sum, effect) => sum + effect.weight, 0)

/** The effect a roll (0 ≤ roll < MUSHROOM_WEIGHT) lands on. */
export function effectForRoll(roll) {
  let left = roll
  for (const effect of MUSHROOM_EFFECTS) {
    if (left < effect.weight) return effect
    left -= effect.weight
  }
  return MUSHROOM_EFFECTS[MUSHROOM_EFFECTS.length - 1]
}

/** How an effect (or none) changes moving about: every field filled in, 1 or off when it doesn't. */
export const effectMotion = (effect) => ({
  scale: effect?.scale ?? 1,
  speed: effect?.speed ?? 1,
  jump: effect?.jump ?? 1,
  gravity: effect?.gravity ?? 1,
  wobble: effect?.wobble ?? 0,
  reverse: Boolean(effect?.reverse),
})
