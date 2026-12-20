/**
 * @file config/islandDig.js
 * @description Treasure digging on Hup Island, the parts both the browser and the server need:
 * where today's dig spots are (public, and island owners' private ones), what can be found, shovel
 * levels, free digs and dig packs, the trading post's trades, and treasure points.
 * Spots come from the UTC date, so every visitor sees the same marks; what a dig finds is rolled on
 * the server (lib/islandDig.js) the moment it's dug, never here.
 */

import { SNACKS } from '@/config/islandNeeds'
import { BRIDGES, CAVE, CLUB_ERA_DECKS, DECKS, LEGACY_DECKS, CAVE_REACH, FALLS, FALLS_REACH, OFFICE, onTrail, PET_SHOP, PIER, PLOTS, PLOT_RADIUS, PORTAL_REACH, SPAWN, TRADER, WORLD_PORTAL, YOGA, YOGA_REACH, deckAt, groundAt, heightAt, islandProps, mainInland } from '@/components/island/terrain'

// --- Digs ---

/** Free digs every wallet gets each UTC day. */
export const FREE_DIGS = 3

/**
 * The most public and private spots one wallet may dig in a UTC day, free and bought digs together
 * (hidden chests and the jackpot chest don't count). It keeps a big buyer from emptying the island
 * for everyone; bought digs past it wait for the next day.
 */
export const DAILY_DIG_CAP = 20

/** Extra free digs each dig period (DIG_PERIOD_HOURS) for owning an island: the best tier you own counts. */
export const OWNER_FREE_BONUS = { reef: 1, lagoon: 2 }

/** How close (metres) you must stand to a spot to dig it. */
export const DIG_REACH = 1.8

/** How close (metres) to the trader's stall opens the trading post. */
export const TRADER_REACH = 4.5
export { TRADER }

/**
 * Shovels, by level: a tool you own and upgrade, which sets how long a dig takes (timed on the
 * server) and how lucky it is (`rare` scales pearls and map pieces, `legendary` the legendary finds).
 * A diamond shovel rolls every dig twice. Island owners dig with at least an iron shovel.
 */
export const SHOVELS = [
  { level: 0, id: 'wooden', name: 'Wooden shovel', emoji: '🪵', digMs: 8000, rare: 1, legendary: 1 },
  { level: 1, id: 'iron', name: 'Iron shovel', emoji: '⛏️', digMs: 4000, rare: 1.25, legendary: 1, coins: 300, priceUsd: 2 },
  { level: 2, id: 'golden', name: 'Golden shovel', emoji: '✨', digMs: 0, rare: 1.25, legendary: 2, gems: 10, priceUsd: 5 },
  { level: 3, id: 'diamond', name: 'Diamond shovel', emoji: '💎', digMs: 0, rare: 1.5, legendary: 3, double: true, priceUsd: 15, supply: 100 },
]

/** A shovel by id ('iron'…), or null. */
export const findShovel = (id) => SHOVELS.find((shovel) => shovel.id === id) ?? null

/** Spots each dig period (DIG_PERIOD_HOURS), spread over the main island's beaches and meadows. */
const SPOTS_PER_DAY = 48

/** Dig packs: more digs once the free ones are used. Sold like the islands (lib/islandShop). */
export const SHOVEL_PACKS = {
  small: { id: 'small', name: '10 digs', digs: 10, priceUsd: 1 },
  big: { id: 'big', name: '60 digs', digs: 60, priceUsd: 5 },
}

// --- Finds ---

/**
 * The coin (the `coins` column) and the Pearl (the rare find with id `gem`) have no fitting emoji.
 * Where a list keeps its icons as emoji, these stand in for them (PearlIcon's Glyph draws them).
 */
export const COIN_GLYPH = 'coin'
export const PEARL_GLYPH = 'pearl'

/**
 * Everything a dig can turn up besides coins. Legendary finds are decor nobody can buy: placed on
 * your island like the starter kit, one placed copy per find (`footprint` keeps them inside it).
 */
export const FINDS = {
  shell: { id: 'shell', name: 'Seashell', emoji: '🐚', rarity: 'common' },
  gem: { id: 'gem', name: 'Pearl', emoji: PEARL_GLYPH, rarity: 'rare' },
  'map-piece': { id: 'map-piece', name: 'Treasure map piece', emoji: '🗺️', rarity: 'rare' },
  'golden-palm': { id: 'golden-palm', name: 'Golden palm', emoji: '🌴', rarity: 'legendary', footprint: 0.9 },
  'treasure-pile': { id: 'treasure-pile', name: 'Treasure pile', emoji: '👑', rarity: 'legendary', footprint: 0.9 },
  'crystal-cluster': { id: 'crystal-cluster', name: 'Crystal cluster', emoji: '🔮', rarity: 'legendary', footprint: 0.7 },
}

/** Legendary finds, the ones you can place on your island. */
export const TREASURE_KIT = Object.values(FINDS).filter((find) => find.footprint)

/** A legendary find by id, or null. */
export const findTreasure = (id) => (FINDS[id]?.footprint ? FINDS[id] : null)

/**
 * The odds, out of their total weight: what one dig turns up. Coins come in a small or a big
 * handful; a legendary find is one of the three, evenly.
 */
export const LOOT = [
  { weight: 50, coins: [2, 6] },
  { weight: 20, find: 'shell' },
  { weight: 10, coins: [12, 30] },
  { weight: 9, find: 'gem' },
  { weight: 7, find: 'map-piece' },
  { weight: 4, legendary: true },
]

// --- Points, trades and prizes ---

/** Treasure points for the all-time leaderboard: a point a coin, plus bonuses for finds. */
export const POINTS = { rare: 20, legendary: 100, chest: 500 }

/** What a hidden chest holds (on top of a legendary find). */
export const CHEST_COINS = 500

/**
 * The trading post at the pier: what you give and what you get. `sell-legendary` needs which
 * legendary (one not standing on any of your islands).
 */
export const TRADES = [
  { id: 'shells-dig', give: { shell: 10 }, label: '10 seashells for 1 dig', get: 'A dig, added to your bought digs' },
  // Coins for digs: what coins are for, day to day. They count as bought digs
  { id: 'coins-dig', give: { coins: 150 }, label: '150 coins for 1 dig', get: 'A dig, added to your bought digs', digs: 1 },
  { id: 'coins-digs', give: { coins: 650 }, label: '650 coins for 5 digs', get: 'Five digs: a little cheaper by the bundle', digs: 5 },
  { id: 'iron', give: { coins: 300 }, label: '300 coins for an iron shovel', get: 'Digs in 4 seconds, more rare finds', shovel: 1 },
  { id: 'golden', give: { gem: 10 }, label: '10 pearls for a golden shovel', get: 'Digs instantly, twice the legendary odds', shovel: 2 },
  { id: 'chest-map', give: { 'map-piece': 4 }, label: '4 map pieces for a treasure map', get: 'Marks a hidden chest on a mini island: 500 coins and a legendary' },
  { id: 'sell-legendary', give: { legendary: 1 }, label: 'A legendary find for 300 coins', get: '300 coins (and the points)', coins: 300 },
  // Snacks for food and water (config/islandNeeds.js)
  ...SNACKS,
]

/** The ISO week of a date (UTC), as YYYY-Www: points are kept per week, and the board adds them all up. */
export function weekKey(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7)
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

// --- Today's spots ---

/**
 * How often digging refreshes: free digs, the public spots and island owners' private spots all
 * come anew every DIG_PERIOD_HOURS (at DIG_PERIOD_TIMES). A multiple of SLOT_HOURS that divides 24,
 * so periods line up with UTC midnight. 12 until 2026-12-14, 6 until TWELVE_HOUR_ROUNDS_FROM, then 12.
 */
export const DIG_PERIOD_HOURS = 12

/** What period names count in (and how long periods ran from 2026-12-14 until TWELVE_HOUR_ROUNDS_FROM). */
const SLOT_HOURS = 6

/** When dig periods went back to 12 hours: 2026-12-17 00:00 UTC. */
const TWELVE_HOUR_ROUNDS_FROM = Date.UTC(2026, 11, 17)

/** How many hours the dig period running at `ms` lasts. */
export const periodHoursAt = (ms) => (ms < TWELVE_HOUR_ROUNDS_FROM ? SLOT_HOURS : DIG_PERIOD_HOURS)

/**
 * The dig period now: 'YYYYMMDD-n', n the 6-hour slot of the UTC day it starts in ('-0' from 00:00,
 * '-2' from 12:00), which fits the CHAR(10) dig_day columns. Counting slots rather than periods
 * keeps a name meaning the same start whatever the period's length, so the 6-hour periods before
 * TWELVE_HOUR_ROUNDS_FROM ('-0' to '-3') read right. (The first 12-hour periods, before 2026-12-14,
 * named their halves '-0' and '-1', so that '-1' reads as 06:00.)
 */
export const digDay = (date = new Date()) => {
  const hours = periodHoursAt(date.getTime())
  const slot = Math.floor(date.getUTCHours() / hours) * (hours / SLOT_HOURS)
  return `${date.toISOString().slice(0, 10).replaceAll('-', '')}-${slot}`
}

/** When the periods turn, for people: "00:00 and 12:00 UTC". */
export const DIG_PERIOD_TIMES = `${new Intl.ListFormat('en', { type: 'conjunction' }).format(
  Array.from({ length: 24 / DIG_PERIOD_HOURS }, (_, i) => `${String(i * DIG_PERIOD_HOURS).padStart(2, '0')}:00`),
)} UTC`

/**
 * The UTC calendar day a dig period falls on ('YYYYMMDD'): the daily cap and golden pieces count per
 * day. Reads the old whole-day form ('YYYY-MM-DD') too, for rows from before the dig periods.
 */
export const calendarDay = (period) => String(period).replaceAll('-', '').slice(0, 8)

/** When the next dig period starts, in ms (periods line up with UTC midnight). */
export const nextDigPeriodAt = (now = Date.now()) => {
  const length = periodHoursAt(now) * 3600 * 1000
  return Math.floor(now / length) * length + length
}

/** When dig period `round` ('YYYYMMDD-n') starts, in ms. */
export const digRoundStart = (round) => {
  const text = String(round)
  return Date.UTC(Number(text.slice(0, 4)), Number(text.slice(4, 6)) - 1, Number(text.slice(6, 8)), Number(text.slice(9) || 0) * SLOT_HOURS)
}

/** When dig period `round` ends, in ms: its start plus that period's length. */
export const digRoundEnd = (round) => {
  const start = digRoundStart(round)
  return start + periodHoursAt(start) * 3600 * 1000
}

/** How far back the round views reach: a week. */
export const ROUNDS_SHOWN_MS = 7 * 24 * 3600 * 1000

/**
 * The dig periods of the past `span` ms, newest (the one now) first: 'YYYYMMDD-n' each. Walks back
 * a period at a time, so it lists the 6-hour periods before TWELVE_HOUR_ROUNDS_FROM as they ran.
 */
export const recentDigRounds = (span = ROUNDS_SHOWN_MS, now = Date.now()) => {
  const rounds = [digDay(new Date(now))]
  while (digRoundStart(rounds.at(-1)) > now - span) rounds.push(digDay(new Date(digRoundStart(rounds.at(-1)) - 1)))
  return rounds
}

/** A small seeded stream (mulberry32 over a string hash): the same day always lays the same spots. */
const seeded = (text) => {
  let s = 2166136261
  for (let i = 0; i < text.length; i++) s = Math.imul(s ^ text.charCodeAt(i), 16777619) >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let props = null
/**
 * The first dig period with the pet shop standing: its spots keep 7 m off the shop and its pen.
 * Earlier periods keep the spots they were laid with.
 */
const PET_SHOP_DIG_FROM = '20261216-3'
// Leave existing rounds and their numbered spots unchanged.
const PORTAL_DIG_FROM = '20261220-0'
const clearOfProps = (x, z, day) => {
  if (day >= PORTAL_DIG_FROM && Math.hypot(WORLD_PORTAL.x - x, WORLD_PORTAL.z - z) < PORTAL_REACH + DIG_REACH + 0.1) return false
  if (day >= PET_SHOP_DIG_FROM && Math.hypot(PET_SHOP.x - x, PET_SHOP.z - z) < 7) return false
  props ??= islandProps()
  const solid = [...props.huts, ...props.palms, ...props.trees, ...props.umbrellas, ...props.sunbathers]
  // Off the yoga mats too, which nobody can stand on to dig
  return solid.every((prop) => Math.hypot(prop.x - x, prop.z - z) > 2) && Math.hypot(TRADER.x - x, TRADER.z - z) > 5 && Math.hypot(OFFICE.x - x, OFFICE.z - z) > 5 && Math.hypot(FALLS.x - x, FALLS.z - z) > FALLS_REACH && Math.hypot(CAVE.x - x, CAVE.z - z) > CAVE_REACH && !onTrail(x, z, 0.5) && Math.hypot(YOGA.x - x, YOGA.z - z) > YOGA_REACH + 2
}

const alongDeck = (x, z, decks) => decks.some((deck) => {
  const dx = deck.end.x - deck.start.x
  const dz = deck.end.z - deck.start.z
  const t = Math.max(0, Math.min(1, ((x - deck.start.x) * dx + (z - deck.start.z) * dz) / (dx * dx + dz * dz)))
  return Math.hypot(x - (deck.start.x + dx * t), z - (deck.start.z + dz * t)) < deck.width / 2 + 2
})

const daySpots = new Map()
/**
 * The first dig period with the Hup Club standing and the plots' bridges gone: its spots keep off
 * the club island's bridge, and may lie where the old bridges came ashore. Earlier periods keep theirs.
 */
const CLUB_DIG_FROM = '20261215-1'
/**
 * The first dig period with the plots' bridges back up beside the club's: its spots keep off all
 * of them. Periods from CLUB_DIG_FROM up to this one keep the spots they were laid with.
 */
const BRIDGES_BACK_FROM = '20261215-3'

/** The decks a dig period's spots were laid round, and the decks they keep a margin from. */
const decksOf = (day) => {
  if (day < CLUB_DIG_FROM) return { decks: LEGACY_DECKS, margin: [...BRIDGES, PIER] }
  if (day < BRIDGES_BACK_FROM) return { decks: CLUB_ERA_DECKS, margin: CLUB_ERA_DECKS }
  return { decks: DECKS, margin: DECKS }
}

/**
 * The day's dig spots: `{ i, x, z }`, numbered from 0, on the main island's sand and grass, clear
 * of the bridges, the pier, the arrival beach, the props and each other.
 */
export function digSpots(day = digDay()) {
  if (daySpots.has(day)) return daySpots.get(day)
  const random = seeded(`hup-island-dig:${day}`)
  const spots = []
  const { decks, margin } = decksOf(day)
  for (let tries = 0; spots.length < SPOTS_PER_DAY && tries < SPOTS_PER_DAY * 80; tries++) {
    const angle = random() * Math.PI * 2
    const r = random() * 80
    const x = Math.cos(angle) * r
    const z = Math.sin(angle) * r
    const inland = mainInland(x, z)
    if (inland < 1.5 || inland > 45) continue
    const ground = groundAt(x, z, { decks })
    if (ground === undefined || ground < 0.05 || deckAt(x, z, { decks }) !== null || alongDeck(x, z, margin)) continue
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 7 || !clearOfProps(x, z, day)) continue
    if (spots.some((spot) => Math.hypot(spot.x - x, spot.z - z) < 7)) continue
    spots.push({ i: spots.length, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 })
  }
  // Keep a few days only: the map is per page load, so this stays small
  if (daySpots.size > 4) daySpots.clear()
  daySpots.set(day, spots)
  return spots
}

// --- Island owners' private spots, and hidden chests ---

/** Private spots each dig period (DIG_PERIOD_HOURS) on each owned island, dug only by its owner (double legendary odds). */
export const PRIVATE_SPOTS = 2
export const PRIVATE_LUCK = 2

/** A private spot's number: 1000 + island * 10 + n, so it never clashes with a public one. */
export const privateSpotId = (plot, n) => 1000 + plot * 10 + n

/** The island a private spot number belongs to, or null for a public one. */
export const privateSpotPlot = (spot) => (spot >= 1000 ? Math.floor((spot - 1000) / 10) : null)

/** The hidden chest's spot number (a treasure map marks one at a time per digger). */
export const CHEST_SPOT = 9999

/** An owned island's private spots for the day: `{ i, x, z, plot }` in world metres, on its grass. */
export function privateSpots(plotId, day = digDay()) {
  const plot = PLOTS[plotId - 1]
  if (!plot) return []
  const random = seeded(`hup-island-dig:${day}:island:${plotId}`)
  return Array.from({ length: PRIVATE_SPOTS }, (_, n) => {
    const angle = random() * Math.PI * 2
    const r = 2.5 + random() * (PLOT_RADIUS - 4.5)
    return { i: privateSpotId(plotId, n), plot: plotId, x: Math.round((plot.x + Math.cos(angle) * r) * 100) / 100, z: Math.round((plot.z + Math.sin(angle) * r) * 100) / 100 }
  })
}

/** Where a hidden chest lies on its mini island: a little off the middle, on the sand rim's edge. */
export function chestSpot(plotId) {
  const plot = PLOTS[plotId - 1]
  if (!plot) return null
  const angle = (plotId * 2.4) % (Math.PI * 2)
  const x = plot.x + Math.cos(angle) * (PLOT_RADIUS - 2)
  const z = plot.z + Math.sin(angle) * (PLOT_RADIUS - 2)
  return { i: CHEST_SPOT, plot: plotId, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, y: heightAt(x, z) }
}

// --- Seasons: the LYX jackpot ---

/**
 * The four golden jackpot pieces of a season. Any dig (free or bought, public or private) can turn
 * one up at GOLDEN_PIECE_CHANCE, but a player finds at most one a day: nobody completes the map in
 * fewer than four days, however many digs they buy. A shovel's luck doesn't change the chance.
 */
export const GOLDEN_PIECES = [
  { id: 'north', name: 'North jackpot piece', emoji: '🧭' },
  { id: 'east', name: 'East jackpot piece', emoji: '🧭' },
  { id: 'south', name: 'South jackpot piece', emoji: '🧭' },
  { id: 'west', name: 'West jackpot piece', emoji: '🧭' },
]
export const GOLDEN_PIECE_CHANCE = 0.08
export const GOLDEN_PIECES_PER_DAY = 1

/** The share of dig pack and shovel sales added to a running season's jackpot (by default). */
export const DEFAULT_POT_SHARE = 0.2

/** The jackpot chest's spot number, and how long digging it takes everyone (shovels don't count). */
export const JACKPOT_SPOT = 9998
export const JACKPOT_DIG_MS = 5000

/**
 * The "What's buried" guide in the Treasure dialog: every kind of find, its base chance (from LOOT's
 * weights, before a better shovel's luck), what it's for and what it scores.
 */
export const BURIED_GUIDE = [
  { emoji: COIN_GLYPH, name: 'Coins', chance: '60%', note: 'Usually 2–6, sometimes 12–30. Spend them at Trader Pete’s on digs and shovels.', points: '1 point each' },
  { emoji: '🐚', name: 'Seashell', chance: '20%', note: '10 shells = 1 dig at Trader Pete’s.', points: '—' },
  { emoji: PEARL_GLYPH, name: 'Pearl', chance: '9%', note: '10 pearls = a golden shovel (instant digs, twice the legendary luck).', points: '+20' },
  { emoji: '🗺️', name: 'Treasure map piece', chance: '7%', note: '4 pieces = a map to a hidden chest on a mini island: 500 coins and a legendary.', points: '+20' },
  { emoji: '👑', name: 'Legendary decor', chance: '4%', note: 'A golden palm, treasure pile or crystal cluster. Place it on your island, or sell it to Pete for 300 coins.', points: '+100' },
]

/** Treasure points for digging up the jackpot. */
export const JACKPOT_POINTS = 1000
