/**
 * @file config/islandFish.js
 * @description Fishing on Hup Island, the parts both the browser and the server need: where you can
 * fish, the fish themselves, rods, casts and bait, and what a catch is worth. The server
 * (lib/islandFish.js) picks the fish and when it bites; the browser only shows it.
 *
 * A cast spends a free cast (FREE_CASTS each dig period) or a bought one (bait). The fish bites a
 * few seconds later, and the reel has to come within the bite's window: too soon spooks it, too
 * late and it's gone. Catches go in your creel, to sell to Trader Pete for coins or grill for food;
 * rare ones score treasure points, every one fills the album, and a fishing season is won by the
 * longest single fish.
 */

import { FALLS, PIER, SWAMP, dockAt } from '@/components/island/terrain'

// --- Casts and bait ---

/** Free casts every dig period (config/islandDig's DIG_PERIOD_HOURS), for everyone. */
export const FREE_CASTS = 5

/** The most casts one wallet may make in a UTC day, free and bait together. */
export const DAILY_CAST_CAP = 40

/** Bait packs: more casts once the free ones are used. Sold like dig packs (lib/islandShop). */
export const BAIT_PACKS = {
  small: { id: 'small', name: '15 casts', casts: 15, priceUsd: 1 },
  big: { id: 'big', name: '90 casts', casts: 90, priceUsd: 5 },
}

// --- Rods ---

/**
 * Rods, by level: how soon a fish bites (`bite`, ms), how long the reel window stays open
 * (`window`, ms), how often rare and legendary fish come (`rare`, `legendary`) and how big fish
 * run (`size`: under 1 skews toward the big end). Bamboo is everyone's; the rest are bought at
 * Trader Pete's, for coins or pearls.
 */
export const RODS = [
  { level: 0, id: 'bamboo', name: 'Bamboo rod', emoji: '🎋', bite: [2500, 8000], window: 1500, rare: 1, legendary: 1, size: 1.4 },
  { level: 1, id: 'carbon', name: 'Carbon rod', emoji: '🎣', bite: [2000, 6000], window: 1800, rare: 1.3, legendary: 1.5, size: 1.15, give: { coins: 400 } },
  { level: 2, id: 'golden', name: 'Golden rod', emoji: '✨', bite: [1500, 4500], window: 2200, rare: 1.7, legendary: 2.5, size: 0.9, give: { gem: 10 } },
]

/** Rarer fish fight harder: the reel window is this much shorter for them (ms). */
export const WINDOW_CUT = { common: 0, uncommon: 100, rare: 250, legendary: 450 }

// --- Fish ---

/** Rarity: treasure points for a catch, and a colour for the album. */
export const FISH_RARITY = {
  common: { name: 'Common', points: 1, color: '#7c8a96' },
  uncommon: { name: 'Uncommon', points: 5, color: '#2f8f6b' },
  rare: { name: 'Rare', points: 20, color: '#3a6fd8' },
  legendary: { name: 'Legendary', points: 100, color: '#d39a1c' },
}

/**
 * Every fish on Hup Island: its length range (cm), its rarity, what Pete pays for one (coins) and a
 * line for the album. Ids are kept for good: catches are stored by them.
 */
export const FISH = {
  sprat: { id: 'sprat', name: 'Sunny sprat', emoji: '🐟', rarity: 'common', cm: [8, 16], coins: 3, note: 'Flickers round the pier posts in bright little shoals.' },
  perch: { id: 'perch', name: 'Pier perch', emoji: '🐟', rarity: 'common', cm: [15, 30], coins: 5, note: 'Lives under the planks and eats whatever falls through.' },
  bream: { id: 'bream', name: 'Bubblegum bream', emoji: '🐠', rarity: 'uncommon', cm: [20, 38], coins: 10, note: 'Pink as a sweet, and just as easy to spot.' },
  snapper: { id: 'snapper', name: 'Coral snapper', emoji: '🐠', rarity: 'uncommon', cm: [30, 60], coins: 15, note: 'Snaps at anything shiny out past the reef.' },
  tuna: { id: 'tuna', name: 'Moonfin tuna', emoji: '🐟', rarity: 'rare', cm: [80, 160], coins: 40, note: 'Its fins glow at night. Only out at sea.' },
  minnow: { id: 'minnow', name: 'Moss minnow', emoji: '🐟', rarity: 'common', cm: [5, 12], coins: 2, note: 'Tiny, green and everywhere the water is fresh.' },
  trout: { id: 'trout', name: 'Falls trout', emoji: '🐟', rarity: 'uncommon', cm: [25, 50], coins: 12, note: 'Leaps up the waterfall when nobody is looking.' },
  koi: { id: 'koi', name: 'Glimmer koi', emoji: '🎏', rarity: 'rare', cm: [35, 70], coins: 30, note: 'The pool’s oldest resident. Some say it grants wishes.' },
  puffer: { id: 'puffer', name: 'Mud puffer', emoji: '🐡', rarity: 'common', cm: [10, 22], coins: 4, note: 'Puffs up in a huff when it’s caught.' },
  catfish: { id: 'catfish', name: 'Bog catfish', emoji: '🐟', rarity: 'uncommon', cm: [40, 90], coins: 14, note: 'Whiskers like a pirate. Hides under the lily pads.' },
  gar: { id: 'gar', name: 'Lily gar', emoji: '🐊', rarity: 'rare', cm: [60, 120], coins: 35, note: 'Long, toothy and mistaken for the swamp’s gator.' },
  hupfish: { id: 'hupfish', name: 'Golden Hupfish', emoji: '✨', rarity: 'legendary', cm: [90, 200], coins: 150, note: 'The island’s legend. Bites once in a blue moon, mostly far out at sea.' },
}

/** A fish by id, or null. */
export const findFish = (id) => FISH[id] ?? null

// --- Where to fish ---

/**
 * The fishing spots and what bites at each, by weight. `sea` is anywhere in a rowboat; the others
 * are places to stand. The Golden Hupfish can bite anywhere, but mostly out at sea.
 */
export const FISHING_SPOTS = {
  pier: { id: 'pier', name: 'the pier', emoji: '🌊', fish: { sprat: 40, perch: 32, bream: 18, snapper: 8, hupfish: 0.4 } },
  pool: { id: 'pool', name: 'the waterfall pool', emoji: '💧', fish: { minnow: 45, trout: 35, koi: 9, hupfish: 0.3 } },
  swamp: { id: 'swamp', name: 'the swamp', emoji: '🪷', fish: { puffer: 42, minnow: 18, catfish: 28, gar: 9, hupfish: 0.3 } },
  sea: { id: 'sea', name: 'the open sea', emoji: '⛵', fish: { sprat: 12, bream: 20, snapper: 34, tuna: 16, hupfish: 1.5 } },
}

/** A fishing spot by id, or null. */
export const findSpot = (id) => FISHING_SPOTS[id] ?? null

// How close to water you must stand to fish there (m): past the pool's rim, the swamp's edge
const POOL_RADIUS = 4.25 * FALLS.scale
const POOL_REACH = 2.2
const SWAMP_REACH = 2.5
// The pier's outer part, from this far along it (0 at the beach, 1 at its end)
const PIER_FROM = 0.45

/** How far along the pier (0 to 1) and how far off its middle line a point is. */
const pierPlace = (x, z) => {
  const dx = PIER.end.x - PIER.start.x
  const dz = PIER.end.z - PIER.start.z
  const length = Math.hypot(dx, dz)
  const t = ((x - PIER.start.x) * dx + (z - PIER.start.z) * dz) / (length * length)
  const across = Math.abs((x - PIER.start.x) * dz - (z - PIER.start.z) * dx) / length
  return { t, across }
}

/**
 * The fishing spot you stand at on foot ('pier', 'pool', 'swamp'), or null. In a rowboat it's
 * always 'sea' (the island page knows that, not the map).
 */
export function fishingSpotAt(x, z) {
  const pier = pierPlace(x, z)
  if (pier.t >= PIER_FROM && pier.t <= 1.05 && pier.across <= PIER.width / 2 + 0.6) return 'pier'
  // An upgraded island's dock fishes like the pier, out past its first stretch
  if ((dockAt(x, z)?.t ?? 0) >= 0.4) return 'pier'
  if (Math.hypot(x - FALLS.x, z - FALLS.z) <= POOL_RADIUS + POOL_REACH) return 'pool'
  if (((x - SWAMP.x) / (SWAMP.rx + SWAMP_REACH)) ** 2 + ((z - SWAMP.z) / (SWAMP.rz + SWAMP_REACH)) ** 2 <= 1) return 'swamp'
  return null
}

// --- Selling and eating ---

/** Grilling one fish (any kind) gives this much food (config/islandNeeds.js's meters). */
export const GRILL_FOOD = 25

/** Coins for bait at Trader Pete's: `bait` casts for `coins`. */
export const COIN_BAIT = { coins: 100, bait: 5 }

/** How long a cast waits for its reel before it goes cold (ms): long past any bite. */
export const CAST_STALE_MS = 20_000

/** A fishing season's winner: the longest single fish caught while it ran. */
export const FISHING_SEASON = 'fishing'

/** Lengths as people read them: "42.5 cm". */
export const cmFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 1, style: 'unit', unit: 'centimeter' })
