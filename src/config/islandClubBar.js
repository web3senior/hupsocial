/**
 * @file config/islandClubBar.js
 * @description The Hup Club's bar: cocktails and the club's own party treats, paid like the Closet
 * (lib/islandShop's kind 'drink', in the network's coin at the dollar price). Each one gives
 * whoever bought it a special dance (components/island/clubDance's SPECIAL_DANCES) and a glow round
 * their feet in its colour for a while, seen by everyone on the island. Each runs its own time, side
 * by side (the same one again adds to it), and you choose which of yours is on. The party treats
 * are made up, Hup's own, like the island's magic mushrooms: no real drug is named or sold. The bar
 * is for islanders who said they're 18+.
 *
 * Plain JavaScript with no imports, so the site, the API and the presence server share it.
 */

/** How long a drink lasts once paid for, in minutes. */
export const DRINK_MINUTES = 15

/** The menu's sections, in order. */
export const BAR_SECTIONS = [
  { id: 'cocktail', name: 'Cocktails' },
  { id: 'party', name: 'Party treats', note: 'The club’s own recipes. Made up, not real.' },
]

/**
 * What the bar sells: `dance` is the special dance it gives, `glow` the colour round your feet,
 * `priceUsd` its price.
 */
export const CLUB_DRINKS = [
  { id: 'mojito', section: 'cocktail', name: 'Mojito', emoji: '🍃', note: 'Fresh mint, hot salsa steps', dance: 'salsa', glow: '#5be38a', priceUsd: 1 },
  { id: 'sunrise', section: 'cocktail', name: 'Tequila Sunrise', emoji: '🌅', note: 'Fast feet: the shuffle', dance: 'shuffle', glow: '#ff9a3c', priceUsd: 1 },
  { id: 'colada', section: 'cocktail', name: 'Piña Colada', emoji: '🍍', note: 'Slow island hips: the hula', dance: 'hula', glow: '#ffe066', priceUsd: 1 },
  { id: 'moondust', section: 'party', name: 'Moon Dust', emoji: '🌙', note: 'Dance like there’s no gravity', dance: 'float', glow: '#a8b8ff', priceUsd: 2 },
  { id: 'glowshot', section: 'party', name: 'Glow Shot', emoji: '⚡', note: 'Pop, lock and robot', dance: 'robot', glow: '#3cf0ff', priceUsd: 2 },
  { id: 'neonfizz', section: 'party', name: 'Neon Fizz', emoji: '🫧', note: 'Jump, jump, hands up', dance: 'rave', glow: '#ff4fd8', priceUsd: 2 },
  { id: 'starcandy', section: 'party', name: 'Star Candy', emoji: '🍬', note: 'Spin like a star', dance: 'spin', glow: '#ffd23c', priceUsd: 3 },
]

export const findDrink = (id) => CLUB_DRINKS.find((drink) => drink.id === id) ?? null
