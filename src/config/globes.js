/**
 * @file config/globes.js
 * @description Hup Globes: where the contracts live, how many globes there are, and the decor
 * catalog.
 *
 * The decor catalog maps each HupGlobeDecor item type id to what it changes in the scene: a
 * thing on the sand, the sand writing, the room behind the globe or the glass. Every item is a
 * limited edition: `supply` (20 for showpieces, 50 for the rest) and `price` are the launch terms
 * /admin/globes creates them with (createItemTypes), in this order so the ids match. After that
 * the contract is the truth: the shop always shows what it will charge and how many are left. A
 * new piece is appended with the next id, never inserted.
 */

import { lukso } from 'wagmi/chains'
import { CONTRACTS } from '@/config/contracts'

// --- Contracts ---

export const GLOBES_CHAIN_ID = lukso.id
export const GLOBES_ADDRESS = CONTRACTS[`chain${GLOBES_CHAIN_ID}`]?.globes || ''
export const GLOBE_DECOR_ADDRESS = CONTRACTS[`chain${GLOBES_CHAIN_ID}`]?.globeDecor || ''

// --- Metadata ---

/** The site's own origin, for absolute links and image URLs in token metadata. */
export const siteUrl = () => (process.env.NEXT_PUBLIC_BASE_URL || 'https://hup.social').replace(/\/+$/, '')

/** Where each LSP4 document lives (api/v1/globes); /admin/globes encodes these into the contracts. */
export const GLOBE_METADATA_URLS = {
  globesCollection: () => `${siteUrl()}/api/v1/globes/collection`,
  globesBase: () => `${siteUrl()}/api/v1/globes/metadata/`,
  decorCollection: () => `${siteUrl()}/api/v1/globes/decor/collection`,
  decorBase: () => `${siteUrl()}/api/v1/globes/decor/metadata/`,
}

// --- Globes ---

/** HupGlobes.MAX_SUPPLY: there will only ever be this many. */
export const GLOBE_MAX_SUPPLY = 4000
/**
 * Minting and re-rolls switched off in the app while the next version of Hup Globes is prepared
 * (2026-12-01: rolls left unrevealed for ~50 minutes expired, and re-rolling costs a full mint).
 * Revealing still works. The contract itself has no pause, so this only closes the app's buttons.
 */
export const GLOBES_MINT_PAUSED = true
export const GLOBES_PAUSED_NOTICE = 'A new version of Hup Globes is on its way. Minting is paused until it’s ready. Globes already minted are safe, and you can still reveal yours.'

/** HupGlobes.MAX_PER_MINT. */
export const GLOBE_MAX_PER_MINT = 10
/** HupGlobes.REVEAL_WINDOW: blocks after the commit's target block that its hash stays readable. */
export const GLOBE_REVEAL_WINDOW = 256
/** LUKSO's slot time, to turn blocks into minutes. */
const LUKSO_BLOCK_SECONDS = 12
/** About how many minutes a mint (or re-roll) has to be revealed in, from the moment it lands. */
export const GLOBE_REVEAL_MINUTES = Math.floor(((GLOBE_REVEAL_WINDOW + 1) * LUKSO_BLOCK_SECONDS) / 60)

/**
 * Whole minutes left to reveal a globe committed at `commitBlock`, given the latest block, or
 * null while either is unknown. Its target is commitBlock + 1, readable for REVEAL_WINDOW blocks.
 */
export const revealMinutesLeft = (commitBlock, blockNumber) => {
  if (commitBlock === undefined || commitBlock === null || blockNumber === undefined || blockNumber === null) return null
  const blocks = Number(commitBlock) + 1 + GLOBE_REVEAL_WINDOW - Number(blockNumber)
  return Math.max(0, Math.floor((blocks * LUKSO_BLOCK_SECONDS) / 60))
}

/** A globe's token number as the bytes32 LSP8 token id. */
export const globeTokenId = (number) => `0x${BigInt(number).toString(16).padStart(64, '0')}`
/** A valid globe number from a route segment or input, or null. */
export const parseGlobeNumber = (value) => {
  const text = String(value ?? '').trim().replace(/^#/, '')
  if (!/^\d{1,4}$/.test(text)) return null
  const number = Number(text)
  return number >= 1 && number <= GLOBE_MAX_SUPPLY ? number : null
}

// --- Decor ---

/**
 * Shop tabs, in order. `things` stand on the sand (several at once), `writing` replaces the
 * hup.social traced in it, and a globe wears one `backdrop`, one `glass` and one `weather` at a time.
 */
export const DECOR_CATEGORIES = [
  { id: 'things', name: 'Things' },
  { id: 'writing', name: 'Writing' },
  { id: 'backdrop', name: 'Backdrop' },
  { id: 'glass', name: 'Glass' },
  { id: 'weather', name: 'Weather' },
]

/**
 * @type {Array<{ typeId: number, category: string, kind: string, name: string, blurb: string, icon?: string, image?: string,
 *   supply: number, price: string, exclusive?: boolean, seasonal?: boolean, inscribable?: boolean }>}
 * `supply` / `price` (LYX): the launch terms /admin/globes creates the item type with.
 * `kind`: the scene builder for things, a lib/globeLooks id for backdrops, glass and weather.
 * `exclusive`: only decor ever draws it, no globe rolls it. `seasonal`: sold in limited windows.
 * `inscribable`: its token carries text (setInscribable on deploy).
 */
export const GLOBE_DECOR = [
  { typeId: 1, category: 'things', kind: 'flamingo', supply: 50, price: '5', icon: '🦩', name: 'Flamingo', blurb: 'Wades at the waterline on one leg.', exclusive: true },
  { typeId: 2, category: 'things', kind: 'gnome', supply: 50, price: '5', icon: '🧙', name: 'Garden Gnome', blurb: 'Keeps watch over the sand. The hat colour is your globe’s pick.', exclusive: true },
  { typeId: 3, category: 'things', kind: 'balloon', supply: 20, price: '15', icon: '🎈', name: 'Hot-Air Balloon', blurb: 'Drifts slowly around the glass.', exclusive: true },
  { typeId: 4, category: 'things', kind: 'beachBall', supply: 50, price: '3', icon: '🏐', name: 'Beach Ball', blurb: 'A splash of colour for any biome, snow included.' },
  { typeId: 5, category: 'things', kind: 'surfboard', supply: 50, price: '3', icon: '🏄', name: 'Surfboard', blurb: 'Planted in the sand, waiting for a wave.' },
  { typeId: 6, category: 'things', kind: 'lantern', supply: 50, price: '3', icon: '🏮', name: 'Lantern', blurb: 'Glows after dark in moonlit globes.' },
  { typeId: 7, category: 'things', kind: 'present', supply: 50, price: '5', icon: '🎁', name: 'Holiday Present', blurb: 'A winter drop, sold for a few weeks a year.', seasonal: true },
  { typeId: 8, category: 'things', kind: 'pumpkin', supply: 50, price: '5', icon: '🎃', name: 'Pumpkin', blurb: 'An autumn drop, sold for a few weeks a year.', seasonal: true },
  { typeId: 9, category: 'writing', kind: 'writing', supply: 50, price: '10', icon: '✍️', name: 'Sand Writing', blurb: 'Swap the hup.social in your sand for your own words. Rewrite it whenever you like.', exclusive: true, inscribable: true },
  { typeId: 10, category: 'backdrop', kind: 'sunset', supply: 50, price: '8', name: 'Sunset', blurb: 'A warm peach and coral room.' },
  { typeId: 11, category: 'backdrop', kind: 'mint', supply: 50, price: '8', name: 'Mint', blurb: 'A cool, fresh green room.' },
  { typeId: 12, category: 'backdrop', kind: 'lavender', supply: 50, price: '8', name: 'Lavender', blurb: 'A soft lilac room.' },
  { typeId: 13, category: 'backdrop', kind: 'midnight', supply: 50, price: '8', name: 'Midnight', blurb: 'A deep blue room that makes the glass glow.' },
  { typeId: 14, category: 'glass', kind: 'frosted', supply: 20, price: '15', name: 'Frosted Glass', blurb: 'Iced over at the edges, with a clear window to peek through.', exclusive: true },
  { typeId: 15, category: 'glass', kind: 'rose', supply: 50, price: '8', name: 'Rose Glass', blurb: 'The whole globe in a pink tint.' },
  { typeId: 16, category: 'glass', kind: 'amber', supply: 50, price: '8', name: 'Amber Glass', blurb: 'A honey-gold tint, like old glass.' },
  { typeId: 17, category: 'things', kind: 'luksoLogo', supply: 20, price: '20', image: '/logos/lukso.svg', name: 'LUKSO Logo', blurb: 'The LUKSO mark in glossy pink, standing proud on your sand.', exclusive: true },
  { typeId: 18, category: 'things', kind: 'sunbather', supply: 20, price: '15', icon: '👙', name: 'Sunbathing Girl', blurb: 'Propped on her elbows in a two-piece, soaking up the sun, sun hat by her side.', exclusive: true },
  { typeId: 19, category: 'things', kind: 'sunbatherBoy', supply: 20, price: '15', icon: '🩳', name: 'Sunbathing Boy', blurb: 'Hands behind his head, catching some sun in his trunks.', exclusive: true },
  { typeId: 20, category: 'things', kind: 'upLogo', supply: 20, price: '20', image: '/logos/universal-profile.svg', name: 'UP Logo', blurb: 'The Universal Profile mark, cut out of a glossy periwinkle tile.', exclusive: true },
  { typeId: 21, category: 'weather', kind: 'rain', supply: 50, price: '10', icon: '🌧️', name: 'Rain', blurb: 'A soft grey cloud and rain falling inside the glass.' },
  { typeId: 22, category: 'weather', kind: 'lightning', supply: 20, price: '15', icon: '⛈️', name: 'Lightning', blurb: 'A storm cloud, rain, and a bolt every few seconds that lights the whole globe up.', exclusive: true },
  { typeId: 23, category: 'weather', kind: 'pinkElectric', supply: 20, price: '20', icon: '⚡', name: 'Pink Electricity', blurb: 'A glowing pink orb with arcs crackling out to the glass, like a plasma ball.', exclusive: true },
]

export const SAND_WRITING = GLOBE_DECOR.find((item) => item.inscribable)

export const decorByTypeId = (typeId) => GLOBE_DECOR.find((item) => item.typeId === Number(typeId)) || null
