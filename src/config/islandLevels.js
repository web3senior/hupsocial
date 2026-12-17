/**
 * @file config/islandLevels.js
 * @description Island levels: an owner pays to raise a mini island from level 1 to level 6, one
 * level at a time. Each level gives room for more objects and NFT frames, and something everyone
 * sees on it (lib/islandShop.js sells them, components/island/Plots.jsx draws them). A level
 * belongs to the island, not the wallet: sold or transferred, the island keeps it. Upgrades feed the
 * running season's prize pot like dig packs do. Pure.
 */

/**
 * Each level: what it costs to reach (USD, paid in a network's coin), how much an island holds,
 * and what it adds, in the order they're reached. Level 1 is every island's to start with.
 */
export const ISLAND_LEVELS = [
  { level: 1, priceUsd: 0, objects: 40, frames: 6, perk: null, name: 'Level 1', blurb: 'Every island starts here.' },
  { level: 2, priceUsd: 5, objects: 55, frames: 8, perk: 'fireflies', name: 'Fireflies', blurb: 'A swarm of fireflies over your island that lights up at night.' },
  { level: 3, priceUsd: 10, objects: 70, frames: 10, perk: 'flag', name: 'Flag', blurb: 'A tall flag flying over your island.' },
  { level: 4, priceUsd: 20, objects: 85, frames: 12, perk: 'dock', name: 'Dock', blurb: 'A wooden dock out into the sea: anyone can walk out on it and fish off the end.' },
  { level: 5, priceUsd: 40, objects: 100, frames: 15, perk: 'beacon', name: 'Beacon', blurb: 'A golden beacon at the end of your dock, seen across the sea, and a golden sign.' },
  {
    level: 6,
    priceUsd: 80,
    objects: 115,
    frames: 18,
    perk: 'treasure',
    name: 'Treasure Coast',
    blurb: 'Gems glinting in your sand, and two little sandbars out at sea with half-buried crates, barrels and a glowing marker. For looks: digs and luck stay the same.',
  },
]

export const MAX_ISLAND_LEVEL = ISLAND_LEVELS.length

/** A level's entry, clamped to the ones there are (a missing level is level 1). */
export const islandLevel = (level) => ISLAND_LEVELS[Math.min(MAX_ISLAND_LEVEL, Math.max(1, Math.floor(Number(level) || 1))) - 1]

/** The level after `level`, or null at the top. */
export const nextIslandLevel = (level) => (Number(level) >= MAX_ISLAND_LEVEL ? null : islandLevel(Number(level) + 1))

/** Whether an island at `level` has `perk` ('fireflies', 'flag', 'dock', 'beacon' or 'treasure'). */
export const hasPerk = (level, perk) => ISLAND_LEVELS.some((entry) => entry.perk === perk && entry.level <= Number(level))

/** A level as stars for signs and labels: ★★★. */
export const levelStars = (level) => '★'.repeat(islandLevel(level).level)
