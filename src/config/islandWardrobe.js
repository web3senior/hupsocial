/**
 * @file config/islandWardrobe.js
 * @description Hup Island's wardrobe (players see it as the Closet): outfits and accessories islanders buy, paid like the islands
 * (lib/islandShop's kind 'wear', in the network's coin at the dollar price), and wear. Owned per wallet
 * (island_wardrobe), account-bound (never resold), and worn through the look's
 * style text (components/island/islanderFigure), one short key per slot. The presence server
 * (server/islandPresence.mjs) takes off anything a walker doesn't own before anyone else sees it.
 *
 * Everyone arrives on the island in the basics (a plain top, bottoms, flip-flops); everything else
 * is bought here. Plain JavaScript with no imports, so the site, the API and the presence server
 * share it. Every item is Hup's own design, drawn in code by islanderFigure's builders: from the
 * `colors` here, or, for the everyday pieces, from `look`, the figure's own features it sets (a hat,
 * an aloha shirt, a swim print…). `colors` is always what the shop shows as the item's dots.
 */

// --- Slots ---

/**
 * Each slot's key in the style text. Kept clear of the look's own keys (s c o h t b). 'a' was the
 * look's free hat; hats are bought now, so an old free hat reads as an item its wearer doesn't own.
 * Seventeen keys at most fit the style text (islanderFigure's STYLE_PATTERN, the presence server's):
 * the look's seven (s c o h t b, and y, where a tattoo goes) and these ten. A boat isn't worn: it's
 * the rowboat you take out from the pier (components/island/boatModel draws it).
 */
export const WARDROBE_SLOTS = {
  hat: 'a',
  jacket: 'j',
  swim: 'f',
  shoes: 'k',
  neck: 'n',
  face: 'g',
  wrist: 'w',
  back: 'p',
  tattoo: 'x',
  boat: 'r',
}

/** The slots in the order the wardrobe lists them, with their names. */
export const SLOT_ORDER = [
  { slot: 'hat', name: 'Hats' },
  { slot: 'jacket', name: 'Shirts, jackets and hero suits' },
  { slot: 'swim', name: 'Prints', note: 'Your whole outfit in a fruit print, swimwear too' },
  { slot: 'shoes', name: 'Sneakers' },
  { slot: 'neck', name: 'Necklaces' },
  { slot: 'face', name: 'Glasses' },
  { slot: 'wrist', name: 'Wrist' },
  { slot: 'back', name: 'Back' },
  { slot: 'tattoo', name: 'Tattoos', note: 'Pick one, then choose where it goes. Clothes over that spot hide it' },
  { slot: 'boat', name: 'Boats', note: 'The rowboat you take out from the pier. Every boat rows the same' },
]

// --- Rarity ---

/** How rare an item is, which sets its price band (see WARDROBE) and its badge colour in the shop. */
export const RARITY = {
  common: { name: 'Common', color: '#8fa3b8' },
  rare: { name: 'Rare', color: '#4f9dff' },
  epic: { name: 'Epic', color: '#b46bff' },
  legendary: { name: 'Legendary', color: '#ffb020' },
}

// --- Items ---

/**
 * Everything for sale, priced in US dollars. `id` is what the style text and the
 * database carry (letters and digits, up to ten). `colors` are the builder's: what each part of the
 * piece is painted. Nothing costs more than $10 (common $1–2, rare $3–5, epic $6–8, legendary $10)
 * and nothing is limited: every piece can be bought by anyone, any time.
 */
export const WARDROBE = [
  // Hats (the figure's own hat builders; a straw sun hat wears its colour as the band)
  // Christmas hats, free to everyone: worn straight away, never bought (`free`)
  { id: 'santaHat', slot: 'hat', name: 'Santa hat', rarity: 'common', priceUsd: 0, free: true, colors: { hat: '#e23a3a', trim: '#ffffff' }, look: { hat: 'santa', hatColor: '#e23a3a' } },
  { id: 'elfHat', slot: 'hat', name: 'Elf hat', rarity: 'common', priceUsd: 0, free: true, colors: { hat: '#2f9e5a', trim: '#e23a3a' }, look: { hat: 'elf', hatColor: '#2f9e5a' } },
  { id: 'trailHat', slot: 'hat', name: 'Western hat', rarity: 'common', priceUsd: 0, free: true, colors: { felt: '#c6844a', band: '#462c28', piping: '#f5bc73' } },
  { id: 'sunhat', slot: 'hat', name: 'Straw sun hat', rarity: 'common', priceUsd: 2, colors: { straw: '#f1d38a', band: '#e94e5b' }, look: { hat: 'sunhat', hatColor: '#e94e5b' } },
  { id: 'cap', slot: 'hat', name: 'Cap', rarity: 'common', priceUsd: 1, colors: { hat: '#e94e5b' }, look: { hat: 'cap', hatColor: '#e94e5b' } },
  { id: 'capBack', slot: 'hat', name: 'Backwards cap', rarity: 'common', priceUsd: 1, colors: { hat: '#2f3a4f' }, look: { hat: 'capBack', hatColor: '#2f3a4f' } },
  { id: 'bandana', slot: 'hat', name: 'Bandana', rarity: 'common', priceUsd: 1, colors: { hat: '#e23a3a' }, look: { hat: 'bandana', hatColor: '#e23a3a' } },
  { id: 'bandanaBk', slot: 'hat', name: 'Pirate bandana', rarity: 'common', priceUsd: 2, colors: { hat: '#232027' }, look: { hat: 'bandana', hatColor: '#232027' } },
  { id: 'bucket', slot: 'hat', name: 'Bucket hat', rarity: 'common', priceUsd: 2, colors: { hat: '#6fdca6' }, look: { hat: 'bucket', hatColor: '#6fdca6' } },

  // Aloha shirts: open over whatever top is worn, short loose sleeves. Their print is [ground, flower, leaf]
  { id: 'aloha1', slot: 'jacket', name: 'Lagoon aloha', rarity: 'common', priceUsd: 2, colors: { ground: '#2fb3c9', flower: '#ff6f91', leaf: '#fff1c9' }, look: { overshirt: ['#2fb3c9', '#ff6f91', '#fff1c9'] } },
  { id: 'aloha2', slot: 'jacket', name: 'Sunset aloha', rarity: 'common', priceUsd: 2, colors: { ground: '#ff7a45', flower: '#fff1c9', leaf: '#2f8f5a' }, look: { overshirt: ['#ff7a45', '#fff1c9', '#2f8f5a'] } },
  { id: 'aloha3', slot: 'jacket', name: 'Night aloha', rarity: 'common', priceUsd: 2, colors: { ground: '#2f3a4f', flower: '#ff9cc2', leaf: '#6fdca6' }, look: { overshirt: ['#2f3a4f', '#ff9cc2', '#6fdca6'] } },
  { id: 'aloha4', slot: 'jacket', name: 'Cream aloha', rarity: 'common', priceUsd: 2, colors: { ground: '#fff1c9', flower: '#e94e5b', leaf: '#2fb38a' }, look: { overshirt: ['#fff1c9', '#e94e5b', '#2fb38a'] } },
  { id: 'aloha5', slot: 'jacket', name: 'Violet aloha', rarity: 'common', priceUsd: 2, colors: { ground: '#6a5acd', flower: '#ffd84a', leaf: '#ff9cc2' }, look: { overshirt: ['#6a5acd', '#ffd84a', '#ff9cc2'] } },

  // Jackets: open down the front over whatever top is worn, long sleeves to the wrist
  { id: 'varsity', slot: 'jacket', name: 'Varsity jacket', rarity: 'rare', priceUsd: 5, colors: { body: '#1f3f8f', sleeve: '#fff4e2', trim: '#ffcf3c' } },
  { id: 'denimJkt', slot: 'jacket', name: 'Denim jacket', rarity: 'common', priceUsd: 3, colors: { body: '#4f7ad1', sleeve: '#4f7ad1', trim: '#dfe9f7' } },
  { id: 'neonJkt', slot: 'jacket', name: 'Neon windbreaker', rarity: 'epic', priceUsd: 7, colors: { body: '#ff3fa4', sleeve: '#2fe0ff', trim: '#f4ff4d' } },

  // Hero suits: Hup's own heroes, each a bodysuit with boots, a cape and its emblem on the chest
  { id: 'heroHup', slot: 'jacket', name: 'Hup Hero', rarity: 'epic', priceUsd: 8, colors: { suit: '#6a3df0', trim: '#ffffff', cape: '#ff3d8a' }, look: { top: 'hero', topColor: '#6a3df0', trim: '#ffffff', bottom: 'shorts', bottomColor: '#6a3df0', shoes: 'boots', shoeColor: '#ffffff', print: null, overshirt: null, hero: { cape: '#ff3d8a', emblem: 'hup', ink: '#6a3df0' } } },
  // The classic cut: gold studs, piping, buckle, gloves and boot tops (islanderFigure's hero.classic)
  { id: 'heroLukso', slot: 'jacket', name: 'LUKSO Guardian', rarity: 'legendary', priceUsd: 10, colors: { suit: '#ff2f7e', trim: '#f4c95d', cape: '#6a3df0' }, look: { top: 'hero', topColor: '#ff2f7e', trim: '#f4c95d', bottom: 'shorts', bottomColor: '#ff2f7e', shoes: 'boots', shoeColor: '#ff2f7e', print: null, overshirt: null, hero: { cape: '#6a3df0', emblem: 'lukso', ink: '#fe005b', classic: true, capeMark: 'lukso', capeInk: '#f4c95d' } } },
  { id: 'heroTide', slot: 'jacket', name: 'Tide Rider', rarity: 'epic', priceUsd: 8, colors: { suit: '#14b8a6', trim: '#f4c95d', cape: '#1f2f5a' }, look: { top: 'hero', topColor: '#14b8a6', trim: '#f4c95d', bottom: 'shorts', bottomColor: '#14b8a6', shoes: 'boots', shoeColor: '#f4c95d', print: null, overshirt: null, hero: { cape: '#1f2f5a', emblem: 'anchor', ink: '#14b8a6' } } },
  { id: 'heroComet', slot: 'jacket', name: 'Star Comet', rarity: 'epic', priceUsd: 8, colors: { suit: '#ff7a1a', trim: '#ffffff', cape: '#1f3f8f' }, look: { top: 'hero', topColor: '#ff7a1a', trim: '#ffffff', bottom: 'shorts', bottomColor: '#ff7a1a', shoes: 'boots', shoeColor: '#ffffff', print: null, overshirt: null, hero: { cape: '#1f3f8f', emblem: 'star', ink: '#ff7a1a' } } },
  { id: 'heroVolt', slot: 'jacket', name: 'Volt Runner', rarity: 'epic', priceUsd: 8, colors: { suit: '#232733', trim: '#ffd84a', cape: '#ffd84a' }, look: { top: 'hero', topColor: '#232733', trim: '#ffd84a', bottom: 'shorts', bottomColor: '#232733', shoes: 'boots', shoeColor: '#ffd84a', print: null, overshirt: null, hero: { cape: '#ffd84a', emblem: 'bolt', ink: '#232733' } } },

  // Fruit prints over the whole outfit, top, bottoms and swimwear: [ground, fruit, leaf]
  { id: 'print1', slot: 'swim', name: 'Orange print', rarity: 'common', priceUsd: 2, colors: { ground: '#fff4e2', fruit: '#ff9a3c', leaf: '#6fbf73' }, look: { print: ['#fff4e2', '#ff9a3c', '#6fbf73'] } },
  { id: 'print2', slot: 'swim', name: 'Cherry print', rarity: 'common', priceUsd: 2, colors: { ground: '#ffffff', fruit: '#e8384f', leaf: '#3f9b5a' }, look: { print: ['#ffffff', '#e8384f', '#3f9b5a'] } },
  { id: 'print3', slot: 'swim', name: 'Lemon print', rarity: 'common', priceUsd: 2, colors: { ground: '#ffe3ec', fruit: '#ffcf3c', leaf: '#5fbf8a' }, look: { print: ['#ffe3ec', '#ffcf3c', '#5fbf8a'] } },
  { id: 'print4', slot: 'swim', name: 'Berry print', rarity: 'common', priceUsd: 2, colors: { ground: '#1f1d24', fruit: '#ff7eb3', leaf: '#7ad3a8' }, look: { print: ['#1f1d24', '#ff7eb3', '#7ad3a8'] } },
  { id: 'print5', slot: 'swim', name: 'Sky print', rarity: 'common', priceUsd: 2, colors: { ground: '#cfefff', fruit: '#ff6f91', leaf: '#ffffff' }, look: { print: ['#cfefff', '#ff6f91', '#ffffff'] } },

  // Sneakers: in place of the island's flip-flops. `upper` is the quarter, `toe` the toe box,
  // `overlay` the toe band, heel counter and high-top shaft, `collar` the padded collar and pull tab,
  // `stripe` the sweep down each side, `sole` the midsole, `outsole` the tread under it
  { id: 'trailBoots', slot: 'shoes', name: 'Western boots', rarity: 'common', priceUsd: 0, free: true, colors: { hide: '#8e4e30', trim: '#d89751', strap: '#482f2b' } },
  { id: 'hiTop', slot: 'shoes', name: 'High-tops', rarity: 'common', priceUsd: 3, colors: { upper: '#ffffff', overlay: '#e23a3a', collar: '#1f1d24', toe: '#ffffff', stripe: '#1f1d24', lace: '#ffffff', sole: '#ffffff', outsole: '#e23a3a' }, high: true },
  { id: 'runner', slot: 'shoes', name: 'Runners', rarity: 'rare', priceUsd: 5, colors: { upper: '#2fe0a8', overlay: '#232733', collar: '#232733', toe: '#2fe0a8', stripe: '#ffffff', lace: '#ffffff', sole: '#ffffff', outsole: '#232733' } },
  { id: 'goldKicks', slot: 'shoes', name: 'Gold kicks', rarity: 'legendary', priceUsd: 10, colors: { upper: '#f4c95d', overlay: '#d9a93a', collar: '#fff6d8', toe: '#f4c95d', stripe: '#ffffff', lace: '#fff6d8', sole: '#fff6d8', outsole: '#c99a2e' }, high: true, glow: '#5a3a08' },

  // Necklaces
  { id: 'charm', slot: 'neck', name: 'Charm necklace', rarity: 'common', priceUsd: 2, colors: { chain: '#f4c95d', charm: '#ff7eb3' } },
  { id: 'chain', slot: 'neck', name: 'Gold chain', rarity: 'rare', priceUsd: 5, colors: { chain: '#f4c95d', charm: '#f4c95d' } },
  { id: 'pendant', slot: 'neck', name: 'Crystal pendant', rarity: 'epic', priceUsd: 7, colors: { chain: '#e8e8f0', charm: '#ff2d8a' }, glow: '#6a0a3a' },
  // Networks' marks on a chain: LUKSO's pink hexagon ring, Ethereum's diamond
  { id: 'luksoChain', slot: 'neck', name: 'LUKSO chain', rarity: 'rare', priceUsd: 5, colors: { chain: '#e8e8f0', charm: '#fe005b' }, glow: '#3a0016' },
  { id: 'ethChain', slot: 'neck', name: 'Ethereum chain', rarity: 'rare', priceUsd: 5, colors: { chain: '#e0a24a', charm: '#2b2d33' } },
  { id: 'pearls', slot: 'neck', name: 'Pearl string', rarity: 'common', priceUsd: 3, colors: { chain: '#fff7e6', charm: '#fff7e6' } },

  // Glasses (the eyes show through the clear ones)
  { id: 'shades', slot: 'face', name: 'Sunglasses', rarity: 'common', priceUsd: 1, colors: { lens: '#1d2733' }, look: { shades: 'on', lens: '#1d2733' } },
  { id: 'roseShades', slot: 'face', name: 'Rose shades', rarity: 'common', priceUsd: 2, colors: { lens: '#5a2a3a' }, look: { shades: 'on', lens: '#5a2a3a' } },
  { id: 'eyePatch', slot: 'face', name: 'Eye patch', rarity: 'common', priceUsd: 1, colors: { frame: '#1d1a1f' }, clear: true },
  { id: 'specs', slot: 'face', name: 'Round specs', rarity: 'common', priceUsd: 2, colors: { frame: '#2a1d18', lens: '#cfefff' }, clear: true },
  { id: 'visor', slot: 'face', name: 'Shield visor', rarity: 'epic', priceUsd: 7, colors: { frame: '#e8e8f0', lens: '#7a4bff' }, glow: '#2a1060' },
  { id: 'hearts', slot: 'face', name: 'Heart shades', rarity: 'rare', priceUsd: 4, colors: { frame: '#ff4f7e', lens: '#5a1030' } },

  // Wrist: on the right wrist
  { id: 'watch', slot: 'wrist', name: 'Sport watch', rarity: 'common', priceUsd: 2, colors: { band: '#1f2a36', face: '#dfe9f7' }, look: { wrist: 'watch' } },
  { id: 'bangle', slot: 'wrist', name: 'Gold bangle', rarity: 'common', priceUsd: 2, colors: { band: '#f4c95d' }, look: { wrist: 'bangle' } },
  { id: 'band', slot: 'wrist', name: 'Wristband', rarity: 'common', priceUsd: 1, colors: { band: '#62d2f2' }, look: { wrist: 'band', bandColor: '#62d2f2' } },
  { id: 'goldWatch', slot: 'wrist', name: 'Gold watch', rarity: 'rare', priceUsd: 5, colors: { band: '#f4c95d', face: '#1f2a36' } },
  { id: 'beads', slot: 'wrist', name: 'Bead bracelet', rarity: 'common', priceUsd: 2, colors: { band: '#ff7a45', face: '#62d2f2' } },

  // Back
  { id: 'backpack', slot: 'back', name: 'Backpack', rarity: 'common', priceUsd: 3, colors: { body: '#ff7a45', strap: '#2f3a4f', pocket: '#ffc46b' } },
  { id: 'wings', slot: 'back', name: 'Angel wings', rarity: 'legendary', priceUsd: 10, colors: { body: '#ffffff', strap: '#fff6d8', pocket: '#ffe08a' }, glow: '#3a3020' },

  // Tattoos: one mark, worn wherever its wearer picks (the look's tattooAt)
  { id: 'tatLukso', slot: 'tattoo', name: 'LUKSO tattoo', rarity: 'common', priceUsd: 2, colors: { ink: '#fe005b' }, design: 'lukso' },
  { id: 'tatHup', slot: 'tattoo', name: 'HUP tattoo', rarity: 'common', priceUsd: 2, colors: { ink: '#1d1a1f' }, design: 'hup' },
  { id: 'tatEth', slot: 'tattoo', name: 'Ethereum tattoo', rarity: 'common', priceUsd: 2, colors: { ink: '#3c3f58' }, design: 'eth' },
  { id: 'tatHeart', slot: 'tattoo', name: 'Heart tattoo', rarity: 'common', priceUsd: 1, colors: { ink: '#e23a3a' }, design: 'heart' },
  { id: 'tatStar', slot: 'tattoo', name: 'Star tattoo', rarity: 'common', priceUsd: 1, colors: { ink: '#1d1a1f' }, design: 'star' },
  { id: 'tatBolt', slot: 'tattoo', name: 'Bolt tattoo', rarity: 'common', priceUsd: 1, colors: { ink: '#2f6fd8' }, design: 'bolt' },
  { id: 'tatAnchor', slot: 'tattoo', name: 'Anchor tattoo', rarity: 'common', priceUsd: 1, colors: { ink: '#1f2f5a' }, design: 'anchor' },

  // Boats: the rowboat from the pier, painted (boatModel's look: paint, stripe, rim, oars, a pennant,
  // a swan's neck and wings, a glow). Sam the boatwright sells them by the pier, as the Closet does
  { id: 'boatSunset', slot: 'boat', name: 'Sunset rowboat', rarity: 'common', priceUsd: 1, colors: { paint: '#ff7a45', stripe: '#fff1c9' }, boat: { paint: '#ff7a45', stripe: '#fff1c9' } },
  { id: 'boatMint', slot: 'boat', name: 'Mint rowboat', rarity: 'common', priceUsd: 1, colors: { paint: '#6fdca6', stripe: '#ffffff' }, boat: { paint: '#6fdca6', stripe: '#ffffff' } },
  { id: 'boatNight', slot: 'boat', name: 'Night rowboat', rarity: 'common', priceUsd: 2, colors: { paint: '#1f2f5a', stripe: '#f4c95d' }, boat: { paint: '#1f2f5a', stripe: '#f4c95d', rim: '#4a3020' } },
  { id: 'boatPirate', slot: 'boat', name: 'Pirate rowboat', rarity: 'rare', priceUsd: 3, colors: { paint: '#232027', stripe: '#e23a3a', flag: '#1d1a1f' }, boat: { paint: '#232027', stripe: '#e23a3a', rim: '#3a2a20', flag: { color: '#1d1a1f', mark: 'star', ink: '#ffffff' } } },
  { id: 'boatLukso', slot: 'boat', name: 'LUKSO rowboat', rarity: 'rare', priceUsd: 5, colors: { paint: '#fe005b', rim: '#f4c95d', flag: '#fe005b' }, boat: { paint: '#fe005b', stripe: '#ffffff', rim: '#f4c95d', oar: '#f4c95d', flag: { color: '#ffffff', mark: 'lukso', ink: '#fe005b' } } },
  { id: 'boatSwan', slot: 'boat', name: 'Swan boat', rarity: 'epic', priceUsd: 8, colors: { paint: '#ffffff', beak: '#ff9a2e', rim: '#f4c95d' }, boat: { paint: '#ffffff', stripe: '#f4c95d', rim: '#f4c95d', wood: '#e8d2b0', swan: true } },
  { id: 'boatGold', slot: 'boat', name: 'Gilded rowboat', rarity: 'legendary', priceUsd: 10, colors: { paint: '#f4c95d', stripe: '#ffffff', flag: '#ffffff' }, boat: { paint: '#f4c95d', stripe: '#ffffff', rim: '#c99a2e', oar: '#fff6d8', glow: '#3a2a08', flag: { color: '#f4c95d', mark: 'hup', ink: '#ffffff' } } },
]

const BY_ID = new Map(WARDROBE.map((item) => [item.id, item]))
const CODES = new Map(Object.entries(WARDROBE_SLOTS).map(([slot, code]) => [code, slot]))

/** The item with this id, or null. */
export const findWear = (id) => BY_ID.get(id) ?? null

/** The slot a style-text key stands for, or null when it isn't a wardrobe key. */
export const wearSlotOf = (code) => CODES.get(code) ?? null

/**
 * A style text with every worn item the wearer doesn't own taken off. `owned` is a Set of item ids;
 * an item in the wrong slot, or one that doesn't exist, comes off too. The look's own keys stay.
 * @param {string} style A style text ('s=2;h=bob;k=hiTop').
 * @param {Set<string>} owned The wearer's item ids.
 * @returns {string} The style text they may wear.
 */
export function keepOwned(style, owned) {
  if (typeof style !== 'string' || !style) return style
  return style
    .split(';')
    .filter((part) => {
      const [code, value] = part.split('=')
      const slot = wearSlotOf(code)
      if (!slot) return true
      const item = findWear(value)
      return Boolean(item && item.slot === slot && (item.free || owned.has(item.id)))
    })
    .join(';')
}
