/**
 * @file lib/globeSeed.js
 * @description Turns a seed into a Hup globe. Everything about the little world inside a globe
 * — its biome, the colour of the stand, which props stand where, what swims or flies around it,
 * and how rare that makes it — is rolled here. A minted globe rolls from the seed HupGlobes
 * fixed onchain at reveal; anything else (samples, unminted previews) rolls from its address.
 * The same seed always rolls the same globe, so the NFT's traits can be recomputed by anyone
 * and the 3D scene (lib/globeScene) only has to draw what this module decides.
 *
 * Decor (HupGlobeDecor tokens) is placed by placeDecor on its own random stream after the roll,
 * so owning decor never changes a globe's props, traits or rarity.
 *
 * GENERATOR_VERSION is part of the seed. Changing any table below changes globes that
 * already exist, so a change that should not re-roll minted globes must bump the version
 * and keep the old tables reachable for tokens minted under the old one.
 */

import { keccak256, stringToBytes } from 'viem'
import { BACKDROPS, GLASS_FINISHES, WEATHERS } from '@/lib/globeLooks'

export const GENERATOR_VERSION = 1

// --- Seeding ---

/**
 * The preview seed for a key (a globe number not yet revealed, a sample): keccak256 of the
 * versioned, lowercased key, as 0x-prefixed hex. A revealed globe uses its onchain seed instead,
 * which nobody can pick, since it comes from a block hash unknown at mint time.
 */
export const previewSeed = (key, version = GENERATOR_VERSION) =>
  keccak256(stringToBytes(`hup-globe:v${version}:${String(key || '').trim().toLowerCase()}`))

/** The key a globe's preview rolls from, before it has an onchain seed. */
export const globeKey = (number) => `globe:${number}`

// A second, independent stream from the same seed, for details only the renderer cares about
export const sceneSeed = (seed) => keccak256(stringToBytes(`${seed}:scene`))

/**
 * sfc32 over the first 128 bits of a hex seed: small, fast, identical in every JS engine,
 * with all 128 bits of state, so every seed walks its own sequence.
 * @param {string} seedHex 0x-prefixed hex, at least 32 hex digits
 */
export const createRng = (seedHex) => {
  const hex = String(seedHex).replace(/^0x/, '').padEnd(32, '0')
  let a = parseInt(hex.slice(0, 8), 16) >>> 0
  let b = parseInt(hex.slice(8, 16), 16) >>> 0
  let c = parseInt(hex.slice(16, 24), 16) >>> 0
  let d = parseInt(hex.slice(24, 32), 16) >>> 0
  const next = () => {
    const t = (((a + b) | 0) + d) | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    return (t >>> 0) / 4294967296
  }
  // Mix the state before the first draw, so seeds that share leading bits diverge at once
  for (let i = 0; i < 12; i++) next()
  const range = (min, max) => min + next() * (max - min)
  const int = (min, max) => Math.floor(range(min, max + 1))
  const chance = (p) => next() < p
  const pick = (list) => list[Math.floor(next() * list.length)]
  // entries: [{ weight, ...value }] → the chosen entry and the share of the pool it held
  const weighted = (entries) => {
    const total = entries.reduce((sum, e) => sum + e.weight, 0)
    let roll = next() * total
    for (const entry of entries) {
      roll -= entry.weight
      if (roll < 0) return { ...entry, odds: entry.weight / total }
    }
    const last = entries[entries.length - 1]
    return { ...last, odds: last.weight / total }
  }
  return { next, range, int, chance, pick, weighted }
}

// --- Tables ---

export const BIOMES = [
  {
    id: 'beach', name: 'Sunny Beach', weight: 30,
    palette: { ground: '#f6dfa8', shore: '#ecca8c', water: '#62d2f2', deep: '#2aa3d8', foam: '#ffffff', foliage: '#7fd06c', foliageDark: '#4ea859', trunk: '#b98a5a', accent: '#ff9cc2' },
    light: 'day', particles: 'sparkles', creatures: ['fish'],
    trees: { type: 'palm', min: 1, max: 2 },
    pool: ['umbrella', 'deckChair', 'sandcastle', 'drink', 'beachBall', 'crab', 'starfish', 'surfboard', 'rocks'],
  },
  {
    id: 'lagoon', name: 'Tropical Lagoon', weight: 20,
    palette: { ground: '#fbe9c0', shore: '#f0d79f', water: '#55e6d4', deep: '#1db3c2', foam: '#ffffff', foliage: '#5fd07c', foliageDark: '#3aa660', trunk: '#a87b52', accent: '#ffb347' },
    light: 'day', particles: 'bubbles', creatures: ['fish'],
    trees: { type: 'palm', min: 2, max: 3 },
    signature: 'hut',
    pool: ['drink', 'crab', 'starfish', 'surfboard', 'umbrella', 'canoe'],
  },
  {
    id: 'autumn', name: 'Maple Cove', weight: 12,
    palette: { ground: '#c8d27a', shore: '#e9cf9b', water: '#6cc4e8', deep: '#3b93c9', foam: '#f4fbff', foliage: '#f28a4b', foliageDark: '#d9583a', trunk: '#8f6446', accent: '#ffd166' },
    light: 'golden', particles: 'leaves', creatures: ['bird'],
    trees: { type: 'maple', min: 2, max: 3 },
    pool: ['mushrooms', 'rocks', 'lantern', 'pumpkin', 'bench'],
  },
  {
    id: 'snow', name: 'Frost Isle', weight: 12,
    palette: { ground: '#f5f9ff', shore: '#dbe7f5', water: '#80bbe8', deep: '#4a8ed0', foam: '#ffffff', foliage: '#5a9b7b', foliageDark: '#3f7a60', trunk: '#8a6a52', accent: '#ff6b7a' },
    light: 'frost', particles: 'snow', creatures: ['bird'],
    trees: { type: 'pine', min: 2, max: 3 },
    signature: 'snowman',
    pool: ['igloo', 'rocks', 'lantern', 'present'],
  },
  {
    id: 'desert', name: 'Oasis Dunes', weight: 10,
    palette: { ground: '#f2c98a', shore: '#e6b673', water: '#48cbd9', deep: '#1f9bb5', foam: '#fff8ea', foliage: '#6cbf5c', foliageDark: '#4a9a4a', trunk: '#a9774b', accent: '#e86f51' },
    light: 'golden', particles: 'dust', creatures: ['bird'],
    trees: { type: 'cactus', min: 2, max: 3 },
    signature: 'palm',
    pool: ['tent', 'rocks', 'jar', 'rocks'],
  },
  {
    id: 'candy', name: 'Candy Shore', weight: 9,
    palette: { ground: '#ffd6e8', shore: '#ffc0da', water: '#b9a8ff', deep: '#8a76ee', foam: '#fff4fb', foliage: '#ff8fc7', foliageDark: '#e86aa8', trunk: '#ffffff', accent: '#7ad9ff' },
    light: 'day', particles: 'petals', creatures: ['fish'],
    trees: { type: 'lollipop', min: 2, max: 3 },
    pool: ['cupcake', 'candyCane', 'gumdrops', 'beachBall', 'gumdrops'],
  },
  {
    id: 'night', name: 'Moonlit Bay', weight: 5,
    palette: { ground: '#d8c79c', shore: '#bcaa82', water: '#2f62ab', deep: '#173b78', foam: '#cfe2ff', foliage: '#3f9070', foliageDark: '#2b6d55', trunk: '#7d5c43', accent: '#ffd36b' },
    light: 'night', particles: 'fireflies', creatures: ['jellyfish'],
    trees: { type: 'palm', min: 1, max: 2 },
    signature: 'campfire',
    pool: ['lantern', 'tent', 'rocks', 'starfish', 'lantern'],
  },
  {
    id: 'golden', name: 'Golden Atoll', weight: 2,
    palette: { ground: '#ffd86b', shore: '#f3c240', water: '#3fd8b2', deep: '#16a68d', foam: '#fffbe6', foliage: '#6fd38a', foliageDark: '#3fae66', trunk: '#c9973f', accent: '#fff1a8' },
    light: 'golden', particles: 'glitter', creatures: ['fish'],
    trees: { type: 'palm', min: 2, max: 2 },
    signature: 'chest',
    pool: ['rocks', 'starfish', 'drink', 'umbrella'],
  },
]

export const BASES = [
  { id: 'blush', name: 'Blush', color: '#f49ab4', band: '#ffd1de', weight: 30 },
  { id: 'mint', name: 'Mint', color: '#86dcbf', band: '#c9f3e4', weight: 20 },
  { id: 'lilac', name: 'Lilac', color: '#bfa2f0', band: '#e4d8fb', weight: 18 },
  { id: 'sky', name: 'Sky', color: '#89c4f0', band: '#cfe7fb', weight: 16 },
  { id: 'cream', name: 'Cream', color: '#efdcb8', band: '#fbf1dc', weight: 10 },
  { id: 'pearl', name: 'Pearl', color: '#f1eefa', band: '#ffffff', weight: 4, sheen: true },
  { id: 'gold', name: 'Gold', color: '#e9b949', band: '#fff0b8', weight: 2, metal: true },
]

// Landmarks are the rare showpieces; at most one per globe
const LANDMARKS = [
  { id: 'none', name: 'None', weight: 80 },
  { id: 'rainbow', name: 'Rainbow', weight: 12 },
  { id: 'lighthouse', name: 'Lighthouse', weight: 6 },
  { id: 'moon', name: 'Tiny Moon', weight: 2 },
]

const FISH_SKINS = [
  { id: 'goldfish', name: 'Goldfish', body: '#ffb547', fin: '#ffd88a', weight: 70 },
  { id: 'tang', name: 'Blue Tang', body: '#4f8cff', fin: '#ffd23f', weight: 22 },
  { id: 'koi', name: 'Koi', body: '#fff6ee', fin: '#ff7a45', weight: 8 },
]

const PROP_NAMES = {
  umbrella: 'Beach Umbrella', deckChair: 'Deck Chair', sandcastle: 'Sandcastle', drink: 'Coconut Drink',
  beachBall: 'Beach Ball', crab: 'Crab', starfish: 'Starfish', rocks: 'Rocks', hut: 'Tiki Hut', canoe: 'Canoe',
  mushrooms: 'Mushrooms', lantern: 'Lantern', pumpkin: 'Pumpkin', bench: 'Bench', snowman: 'Snowman',
  igloo: 'Igloo', present: 'Present', tent: 'Tent', jar: 'Clay Jar', cupcake: 'Cupcake', candyCane: 'Candy Cane',
  gumdrops: 'Gumdrops', surfboard: 'Surfboard', campfire: 'Campfire', chest: 'Treasure Chest', palm: 'Palm', maple: 'Maple',
  pine: 'Pine', cactus: 'Cactus', lollipop: 'Lollipop Tree', rainbow: 'Rainbow', lighthouse: 'Lighthouse', moon: 'Tiny Moon',
  flamingo: 'Flamingo', gnome: 'Garden Gnome', balloon: 'Hot-Air Balloon', luksoLogo: 'LUKSO Logo', upLogo: 'UP Logo',
  sunbather: 'Sunbathing Girl', sunbatherBoy: 'Sunbathing Boy',
}

// Room each prop keeps clear around itself on the sand, in globe radii
const FOOTPRINT = {
  palm: 0.12, maple: 0.15, pine: 0.13, cactus: 0.1, lollipop: 0.1, hut: 0.17, lighthouse: 0.12, tent: 0.16,
  igloo: 0.16, umbrella: 0.13, deckChair: 0.12, sandcastle: 0.15, snowman: 0.1, campfire: 0.1, chest: 0.11,
  canoe: 0.15, bench: 0.13, cupcake: 0.09, surfboard: 0.07, flamingo: 0.08, gnome: 0.07, luksoLogo: 0.13, upLogo: 0.13, sunbather: 0.16, sunbatherBoy: 0.16,
}
const DEFAULT_FOOTPRINT = 0.07
// Tall things stay nearer the middle so their tops clear the curve of the glass
const TALL = new Set(['palm', 'maple', 'pine', 'lollipop', 'lighthouse', 'cactus'])

export const TIERS = [
  { name: 'Legendary', min: 13.2 },
  { name: 'Epic', min: 10.95 },
  { name: 'Rare', min: 8.95 },
  { name: 'Uncommon', min: 6.9 },
  { name: 'Common', min: 0 },
]

/**
 * How often each tier rolls under GENERATOR_VERSION 1, in percent, measured over 500,000 random
 * seeds (2026-11-30). Shown to buyers so a re-roll is a known gamble. Re-measure whenever a table
 * above changes, by rolling a large sample of random seeds and counting tiers.
 */
export const TIER_ODDS = { Common: 45.6, Uncommon: 29.7, Rare: 16.5, Epic: 6.7, Legendary: 1.5 }

// --- Shoreline ---

/**
 * Where the sand meets the sea. Land lies behind the line (z smaller, away from the viewer),
 * water in front of it; the line wobbles and leans so no two beaches match.
 */
export const shorelineZ = (shape, x) =>
  shape.shoreZ + shape.shoreTilt * x + shape.waves.reduce((sum, w) => sum + w.amp * Math.sin(w.k * x + w.phase), 0)

// --- Writing ---

/** The text every globe has traced in its sand, until its owner writes their own (Sand Writing decor). */
export const DEFAULT_WRITING = 'hup.social'

/** Longest text Sand Writing takes, in UTF-8 bytes (HupGlobeDecor.MAX_INSCRIPTION_BYTES). */
export const MAX_WRITING_BYTES = 24

const WRITING_WIDTH = 0.6
const WRITING_DEPTH = 0.2

/**
 * The strip of beach kept clear for the writing: centred, facing the front, its near edge a
 * little way back from the most inland point of the shore under it, so no letter gets wet.
 */
export const writingZone = (shape) => {
  let front = Infinity
  for (let i = 0; i <= 10; i++) front = Math.min(front, shorelineZ(shape, -WRITING_WIDTH / 2 + (WRITING_WIDTH * i) / 10))
  return { x: 0, z: front - WRITING_DEPTH / 2 - 0.06, width: WRITING_WIDTH, depth: WRITING_DEPTH }
}

/**
 * Sand Writing text as the scene will draw it: trimmed, single spaces, no control characters,
 * cut to MAX_WRITING_BYTES. Empty means "draw the default".
 */
export const cleanWriting = (text) => {
  let clean = String(text || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()
  const encoder = new TextEncoder()
  while (encoder.encode(clean).length > MAX_WRITING_BYTES) clean = Array.from(clean).slice(0, -1).join('')
  return clean
}

// --- Placement ---

const inZone = (zone, x, z, footprint) =>
  Boolean(zone) && Math.abs(x - zone.x) < zone.width / 2 + footprint * 0.8 && Math.abs(z - zone.z) < zone.depth / 2 + footprint * 0.8

// Positions are absolute (globe radii) on the sand: x across, z toward the viewer
const place = (rng, placed, shape, footprint, { maxR = 0.62, minInland = 0.06, maxInland = Infinity, tries = 60, zone = null } = {}) => {
  for (let i = 0; i < tries; i++) {
    const r = Math.sqrt(rng.next()) * maxR
    const angle = rng.range(0, Math.PI * 2)
    const x = Math.cos(angle) * r
    const z = Math.sin(angle) * r
    const inland = shorelineZ(shape, x) - z
    if (inland < minInland || inland > maxInland) continue
    if (inZone(zone, x, z, footprint)) continue
    const clear = placed.every((p) => Math.hypot(p.x - x, p.z - z) > (p.footprint + footprint) * 0.8)
    if (clear) return { x, z }
  }
  return null
}

// --- Logic ---

/**
 * Rolls a globe. Pure: no DOM, no three.js, safe on the server.
 * @param {string} key what it is called (globeKey(number) for a globe); also its preview seed
 * @param {{ seed?: string }} [options] `seed`: the onchain seed of a revealed globe; without it
 *   the globe rolls from the key, as a preview.
 * @returns {{ key: string, seed: string, sceneSeed: string, version: number, biome: object, base: object,
 *   landmark: object, creature: object, particles: string, light: string, shape: object,
 *   props: Array<{ type: string, x: number, z: number, rotation: number, scale: number, variant: number }>,
 *   rarity: { score: number, tier: string }, traits: Array<{ trait_type: string, value: string|number }> }}
 */
export function rollGlobe(key, { seed: onchainSeed } = {}) {
  const seed = onchainSeed || previewSeed(key)
  const rng = createRng(seed)
  let score = 0
  const surprise = (odds) => { score += -Math.log2(odds) }

  const biome = rng.weighted(BIOMES)
  surprise(biome.odds)
  const base = rng.weighted(BASES)
  surprise(base.odds)

  // The beach: a shoreline across the front of the globe, sand rising toward the back
  const shape = {
    shoreZ: rng.range(0.1, 0.24),
    shoreTilt: rng.range(-0.28, 0.28),
    waves: [0, 1].map((i) => ({ k: rng.range(3, 7) + i * 3, amp: rng.range(0.015, 0.045) / (i + 1), phase: rng.range(0, Math.PI * 2) })),
    rise: rng.range(0.1, 0.16),
  }
  // Kept clear before anything is placed, so no prop ever stands on the writing
  const writing = writingZone(shape)

  const placed = []
  const add = (type, spot) => {
    placed.push({
      type, x: spot.x, z: spot.z, footprint: FOOTPRINT[type] ?? DEFAULT_FOOTPRINT,
      rotation: rng.range(0, Math.PI * 2), scale: rng.range(0.92, 1.08), variant: rng.int(0, 2),
    })
  }
  const spotFor = (type, options = {}) =>
    place(rng, placed, shape, FOOTPRINT[type] ?? DEFAULT_FOOTPRINT, { zone: writing, ...(TALL.has(type) ? { maxR: 0.46 } : {}), ...options })

  // Trees stand at the back so the beach in front stays open, like a stage
  const treeCount = rng.int(biome.trees.min, biome.trees.max)
  for (let i = 0; i < treeCount; i++) {
    const spot = spotFor(biome.trees.type, { minInland: 0.3 })
    if (spot) add(biome.trees.type, spot)
  }

  if (biome.signature) {
    const spot = spotFor(biome.signature, { minInland: 0.12 })
    if (spot) add(biome.signature, spot)
  }

  const landmark = rng.weighted(LANDMARKS)
  surprise(landmark.odds)
  if (landmark.id === 'lighthouse') {
    const spot = spotFor('lighthouse', { minInland: 0.1 })
    if (spot) add('lighthouse', spot)
  }

  // Distinct props from the biome's pool, shuffled by the seed
  const pool = [...new Set(biome.pool)]
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  const wanted = Math.min(pool.length, rng.int(3, 5))
  let extras = 0
  for (const type of pool.slice(0, wanted)) {
    const shoreline = type === 'crab' || type === 'starfish' || type === 'canoe'
    const spot = spotFor(type, shoreline ? { maxR: 0.66, minInland: 0.03, maxInland: 0.13 } : {})
    if (!spot) continue
    add(type, spot)
    extras++
  }
  score += Math.max(0, extras - 3) * 0.5

  const creatureType = rng.pick(biome.creatures)
  let creature
  if (creatureType === 'fish') {
    const skin = rng.weighted(FISH_SKINS)
    surprise(skin.odds)
    creature = { type: 'fish', name: skin.name, count: rng.int(1, 3), body: skin.body, fin: skin.fin }
  } else if (creatureType === 'jellyfish') {
    creature = { type: 'jellyfish', name: 'Moon Jelly', count: rng.int(2, 3), body: '#c9b6ff', fin: '#f2e9ff' }
  } else {
    const bird = rng.chance(0.15) ? { name: 'Cardinal', body: '#e2403f', fin: '#ff9b6b' } : { name: 'Bluebird', body: '#6fa8ff', fin: '#ffe3a3' }
    if (bird.name === 'Cardinal') surprise(0.15)
    creature = { type: 'bird', count: rng.int(1, 2), ...bird }
  }

  const goldenHour = biome.light === 'day' && rng.chance(0.2)
  if (goldenHour) surprise(0.2)
  const light = goldenHour ? 'golden' : biome.light

  const tier = TIERS.find((t) => score >= t.min).name
  const landmarkName = landmark.id === 'none' ? 'None' : landmark.name

  const traits = [
    { trait_type: 'Biome', value: biome.name },
    { trait_type: 'Globe Base', value: base.name },
    { trait_type: 'Light', value: { day: 'Daylight', golden: 'Golden Hour', frost: 'Frost', night: 'Moonlight' }[light] },
    { trait_type: 'Creature', value: `${creature.name} ×${creature.count}` },
    { trait_type: 'Landmark', value: landmarkName },
    { trait_type: 'Props', value: placed.length },
    { trait_type: 'Rarity', value: tier },
  ]

  return {
    key: String(key || '').toLowerCase(),
    seed,
    sceneSeed: sceneSeed(seed),
    version: GENERATOR_VERSION,
    minted: Boolean(onchainSeed),
    decor: [],
    biome: { id: biome.id, name: biome.name, palette: biome.palette },
    base: { id: base.id, name: base.name, color: base.color, band: base.band, sheen: !!base.sheen, metal: !!base.metal },
    landmark: { id: landmark.id, name: landmarkName },
    creature,
    particles: biome.particles,
    light,
    shape,
    writing,
    writingText: DEFAULT_WRITING,
    look: { backdrop: null, glass: null, weather: null },
    props: placed.map(({ footprint, ...prop }) => prop),
    propNames: PROP_NAMES,
    rarity: { score: Math.round(score * 100) / 100, tier },
    traits,
  }
}

// --- Decor ---

/** Most decor pieces one globe shows, so the beach never turns into a junk shop. */
export const MAX_DECOR = 6

// Decor that floats in the glass instead of standing on the sand
const FLOATING = new Set(['balloon'])
// Decor that wades at the waterline
const SHORELINE = new Set(['flamingo', 'crab', 'starfish', 'canoe'])
// Decor that lies in the shade: under the globe's beach umbrella, or under one it brings along
const IN_THE_SHADE = new Set(['sunbather'])
// How far in front of an umbrella's pole a shaded towel lies, so the pole clears her
const SHADE_OFFSET = 0.085

/**
 * Places decor pieces in a rolled globe. Each kind draws from its own stream (the globe's seed
 * and the kind), so buying one piece doesn't shuffle the others, and nothing here touches the
 * rolled props, traits or rarity. Kinds repeat at most once each, MAX_DECOR in all.
 * @param {ReturnType<typeof rollGlobe>} globe
 * @param {string[]} kinds scene builder names, in the order they should claim space
 * @param {{ writing?: string, backdrop?: string|null, glass?: string|null, weather?: string|null }} [options]
 *   `writing`: Sand Writing text to trace instead of the default; `backdrop` / `glass` /
 *   `weather`: ids from lib/globeLooks to wear instead of the rolled room, glass and clear sky
 * @returns {ReturnType<typeof rollGlobe>} the same globe with `decor`, `writingText` and `look` filled in
 */
export function placeDecor(globe, kinds = [], { writing, backdrop = null, glass = null, weather = null } = {}) {
  const writingText = cleanWriting(writing) || DEFAULT_WRITING
  const look = {
    backdrop: BACKDROPS[backdrop] ? backdrop : null,
    glass: GLASS_FINISHES[glass] ? glass : null,
    weather: WEATHERS[weather] ? weather : null,
  }
  // Whoever lies in the shade goes first, so nothing else is set down on her towel; then small
  // pieces, so a logo isn't left behind a hut by a big beach towel
  const shadeFirst = (kind) => (IN_THE_SHADE.has(kind) ? 0 : 1)
  const unique = [...new Set(kinds)]
    .filter((kind) => PROP_NAMES[kind])
    .slice(0, MAX_DECOR)
    .sort((a, b) => shadeFirst(a) - shadeFirst(b) || (FOOTPRINT[a] ?? DEFAULT_FOOTPRINT) - (FOOTPRINT[b] ?? DEFAULT_FOOTPRINT))
  if (!unique.length) return { ...globe, decor: [], writingText, look }

  const placed = globe.props.map((p) => ({ x: p.x, z: p.z, footprint: FOOTPRINT[p.type] ?? DEFAULT_FOOTPRINT }))
  const decor = []
  for (const kind of unique) {
    const rng = createRng(keccak256(stringToBytes(`${globe.seed}:decor:${kind}`)))
    if (FLOATING.has(kind)) {
      const angle = rng.range(0, Math.PI * 2)
      decor.push({ type: kind, x: Math.cos(angle) * 0.3, z: Math.sin(angle) * 0.22 - 0.08, rotation: rng.range(0, Math.PI * 2), scale: 1, variant: rng.int(0, 2), floating: true })
      continue
    }
    const footprint = FOOTPRINT[kind] ?? DEFAULT_FOOTPRINT
    if (IN_THE_SHADE.has(kind)) {
      const umbrella = globe.props.find((p) => p.type === 'umbrella')
      if (umbrella) {
        // In front of the pole if there's dry sand and room, else behind it. Rolled props near the
        // umbrella (the umbrella itself aside) may not stand on her towel either
        const free = ([x, z]) => shorelineZ(globe.shape, x) - z > 0.03
          && placed.every((p) => (p.x === umbrella.x && p.z === umbrella.z) || Math.hypot(p.x - x, p.z - z) > (p.footprint + footprint) * 0.6)
        // In front of the pole, then beside it (still under the canopy), behind it last
        const spot = [
          [umbrella.x, umbrella.z + SHADE_OFFSET],
          [umbrella.x - 0.09, umbrella.z + 0.04],
          [umbrella.x + 0.09, umbrella.z + 0.04],
          [umbrella.x, umbrella.z - SHADE_OFFSET],
        ].find(free)
        if (spot) {
          placed.push({ x: spot[0], z: spot[1], footprint })
          decor.push({ type: kind, x: spot[0], z: spot[1], rotation: 0, scale: 1, variant: rng.int(0, 2) })
          continue
        }
      }
    }
    const options = SHORELINE.has(kind) ? { maxR: 0.66, minInland: 0.03, maxInland: 0.13 } : TALL.has(kind) ? { maxR: 0.46 } : {}
    // Of a few free spots, the one nearest the viewer, so a new piece stands where it's seen
    // rather than behind a hut. A bought piece always shows: if the beach around the writing is
    // full, it may stand on it
    let spot = null
    for (let i = 0; i < 10; i++) {
      const option = place(rng, placed, globe.shape, footprint, { zone: globe.writing, tries: 60, ...options })
      if (option && (!spot || option.z > spot.z)) spot = option
    }
    if (!spot) {
      // No room clear of the writing: of a few spots, the one that covers the least of it
      const clearOf = ({ x, z }, zone) => Math.hypot(Math.max(0, Math.abs(x - zone.x) - zone.width / 2), Math.max(0, Math.abs(z - zone.z) - zone.depth / 2))
      for (let i = 0; i < 10; i++) {
        const option = place(rng, placed, globe.shape, footprint, { tries: 40, ...options })
        if (option && (!spot || clearOf(option, globe.writing) > clearOf(spot, globe.writing))) spot = option
      }
    }
    if (!spot) continue
    placed.push({ ...spot, footprint })
    decor.push({
      type: kind, x: spot.x, z: spot.z, rotation: rng.range(0, Math.PI * 2), scale: rng.range(0.94, 1.06), variant: rng.int(0, 2),
      // No umbrella on this beach: she brings her own
      ...(IN_THE_SHADE.has(kind) ? { umbrella: true } : {}),
    })
  }
  return { ...globe, decor, writingText, look }
}
