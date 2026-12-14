/**
 * @file config/islandNeeds.js
 * @description Food and water on Hup Island: two meters each digger keeps (island_diggers.food and
 * .water, 0 to NEEDS_MAX), shared by the browser and the server (lib/islandDig.js).
 *
 * They're a light loop, never a wall:
 * - They only go down from playing (each dig uses a little), never while you're away.
 * - Low never stops you. Thirsty, you can't run; hungry, digs take a few seconds longer.
 * - Both high, you're well fed: rare finds turn up a little more often.
 * - Water is free at the waterfall's pool and along its stream. Food comes free from shaking a palm
 *   (a few coconuts a dig period), or from Trader Pete's snacks, paid in coins.
 *   Neither is ever sold for real money.
 *
 * Plain JavaScript with no imports, so anything can share it.
 */

/** A full meter. Everyone starts full. */
export const NEEDS_MAX = 100

/** What one dig uses (chests and the jackpot use nothing). */
export const DIG_DRAIN = { food: 6, water: 8 }

/** Below this much water you're thirsty: no running until you drink. */
export const THIRSTY_AT = 25
/** Below this much food you're hungry: every dig takes HUNGRY_DIG_MS longer. */
export const HUNGRY_AT = 25
export const HUNGRY_DIG_MS = 4000

/** Both meters at or above this, you're well fed: rare finds come this much more often. */
export const WELL_FED_AT = 70
export const WELL_FED_RARE = 1.2

/** A drink at the waterfall's pool or its stream. Free, as often as you like. */
export const DRINK_WATER = 40

/** A coconut shaken from a palm: free, a few each dig period (DIG_PERIOD_HOURS). */
export const COCONUT = { food: 15, water: 10 }
export const COCONUTS_PER_PERIOD = 3

/** How close to a palm (metres from its trunk) you shake it, and how close to the water you drink. */
export const PALM_REACH = 1.9
export const WATER_REACH = 1.8

/** Trader Pete's snacks, paid in coins. They join the trading post's TRADES. */
export const SNACKS = [
  { id: 'fruit-bowl', emoji: '🍉', give: { coins: 15 }, label: 'A fruit bowl for 15 coins', get: '+30 food, +15 water', food: 30, water: 15 },
  { id: 'grilled-fish', emoji: '🐟', give: { coins: 35 }, label: 'Grilled fish for 35 coins', get: '+70 food', food: 70, water: 0 },
]

/** How a digger is doing: `thirsty`, `hungry` and `wellFed`, from their meters. */
export const needsState = (food, water) => ({
  thirsty: water < THIRSTY_AT,
  hungry: food < HUNGRY_AT,
  wellFed: food >= WELL_FED_AT && water >= WELL_FED_AT,
})
