/**
 * @file config/islandPets.js
 * @description Hup Island's pet shop: the dog breeds (and the seal) Penny sells, what they cost, the food that
 * fills a pet's bowl (the credit its AI chats run on) and the limits every pet keeps. Shared by
 * the page (PetShop, PetCard, Pets), the site (lib/islandPets) and the presence server
 * (server/islandPets.mjs), so it is pure and imports nothing.
 *
 * Pets are sold like Closet items: a dollar price paid in the network's coin, no supply caps, and
 * they can be bought as a gift.
 *
 * A breed's `look` is what petFigure builds its dog from:
 *  - size: the whole dog, 1 being a golden retriever's
 *  - legs, body, girth: leg length, body length and how stocky it is, against a golden retriever's
 *  - snout: how long its muzzle is (a pug's is short)
 *  - coat, dark, light: its main colour, its ears and markings, its chest, belly and muzzle
 *  - ears: 'flop' (a retriever's), 'long', 'prick', 'bat' or 'fold'
 *  - tail: 'plume' (a retriever's), 'otter', 'whip', 'curl', 'stub' or 'pom'
 *  - pattern: null, 'saddle', 'spots', 'mask', 'blaze' or 'tricolor' (with `mark` its colour)
 *  - socks: the colour of its lower legs and paws, if not its light colour
 *  - fluff: a ruff round its neck (0 to 1); poms: a poodle's pompoms
 *  - eyes, collar
 *  - kind: 'seal' for the one pet that isn't a dog (petFigure builds it a seal's body); dogs leave it out
 */

// --- Breeds ---

/**
 * What each tier costs: in USD for the dogs (the Closet's range: at most $10), and a fixed LYX price
 * (`priceLyx`, paid on LYX_CHAIN_ID) for Super Legendary, the seal's, of which only so many exist.
 */
export const PET_TIERS = {
  common: { name: 'Common', priceUsd: 5 },
  rare: { name: 'Rare', priceUsd: 8 },
  legendary: { name: 'Legendary', priceUsd: 10 },
  super: { name: 'Super Legendary', priceUsd: null, priceLyx: 100, limited: true },
}

const breed = (id, name, tier, blurb, persona, names, look) => ({
  id,
  name,
  tier,
  priceUsd: PET_TIERS[tier].priceUsd,
  priceLyx: PET_TIERS[tier].priceLyx ?? null,
  limited: Boolean(PET_TIERS[tier].limited),
  blurb,
  persona,
  names,
  look,
})

/** Every breed in the shop, in the order the shop shows them: the dogs, then the seal. */
export const PET_BREEDS = [
  breed('shiba', 'Shiba Inu', 'common', 'Bold, foxy and a little stubborn. Famous for zoomies.', 'bold, foxy and a little stubborn, with sudden zoomies and a proud curly tail', ['Mochi', 'Yuzu', 'Kenji', 'Hana', 'Doge'], {
    size: 0.82, coat: '#d9772e', dark: '#b8601f', light: '#f6ead8', ears: 'prick', tail: 'curl', collar: '#3f8fd1',
  }),
  breed('corgi', 'Corgi', 'common', 'Short legs, big heart, bigger ears. Herds anything that moves.', 'cheerful and bossy in a sweet way, waddling on short legs and herding everyone', ['Biscuit', 'Waffles', 'Peanut', 'Toast', 'Nugget'], {
    size: 0.85, legs: 0.5, body: 1.12, girth: 1.08, coat: '#e0893a', dark: '#c4702a', light: '#fbf3e6', ears: 'bat', tail: 'stub', socks: '#fbf3e6', collar: '#d6404f',
  }),
  breed('beagle', 'Beagle', 'common', 'A nose that never stops. Will follow a smell anywhere.', 'curious and nosy, always following your nose to the next good smell', ['Snoopy', 'Bagel', 'Copper', 'Daisy', 'Scout'], {
    size: 0.82, coat: '#c98a45', dark: '#8a5a2c', light: '#fbf6ee', ears: 'long', tail: 'whip', pattern: 'saddle', mark: '#2e2622', socks: '#fbf6ee', collar: '#3faa5a',
  }),
  breed('dachshund', 'Dachshund', 'common', 'A long dog with a long name. Brave as a lion.', 'brave as a lion in a very long, very low body, and a little dramatic', ['Pretzel', 'Frank', 'Oscar', 'Noodle', 'Strudel'], {
    size: 0.78, legs: 0.42, body: 1.38, girth: 0.92, snout: 1.15, coat: '#a8532a', dark: '#7d3a1b', light: '#c8784a', ears: 'long', tail: 'whip', collar: '#f4c95d',
  }),
  breed('pug', 'Pug', 'common', 'Snorts, wiggles and naps. A clown in a tiny tuxedo face.', 'a snorty, wiggly little clown who loves naps and snacks', ['Otis', 'Pickle', 'Mabel', 'Dumpling', 'Frank'], {
    size: 0.66, legs: 0.85, girth: 1.18, snout: 0.32, coat: '#e2c391', dark: '#2a221e', light: '#efd9b1', ears: 'fold', tail: 'curl', pattern: 'mask', mark: '#2a221e', collar: '#d6404f',
  }),
  breed('chihuahua', 'Chihuahua', 'common', 'Tiny, fearless and loud about it. Big ears hear everything.', 'tiny but fearless, a little loud, and very sure you are the best human ever', ['Taco', 'Peanut', 'Chica', 'Pepe', 'Lulu'], {
    size: 0.5, legs: 0.95, girth: 0.9, snout: 0.55, coat: '#e8c79a', dark: '#c9a06e', light: '#f7ead3', ears: 'bat', tail: 'whip', eyes: '#1c1512', collar: '#e573b5',
  }),
  breed('lab-black', 'Black Lab', 'common', 'Loyal, gentle and always ready for a swim or a ball.', 'loyal and gentle, mad about swimming and balls', ['Shadow', 'Bear', 'Midnight', 'Onyx', 'Luna'], {
    size: 1, coat: '#2b2a2e', dark: '#1d1c20', light: '#3a383d', ears: 'flop', tail: 'otter', collar: '#e0893a', eyes: '#5a3a1a',
  }),
  breed('lab-choc', 'Chocolate Lab', 'common', 'Sweet as its name. Thinks every person is a new best friend.', 'sweet and goofy, sure that every person is a new best friend', ['Cocoa', 'Mocha', 'Hershey', 'Fudge', 'Brownie'], {
    size: 1, coat: '#6b4128', dark: '#55331f', light: '#7c4e33', ears: 'flop', tail: 'otter', collar: '#3f8fd1', eyes: '#c99a4a',
  }),
  breed('golden', 'Golden Retriever', 'rare', 'Sunny, soft and friends with everyone. Never met a ball it didn’t fetch.', 'sunny, soft-hearted and friends with everyone, never happier than with a ball in its mouth', ['Sunny', 'Honey', 'Biscuit', 'Maple', 'Goldie'], {
    size: 1, coat: '#d99a4e', dark: '#b97a35', light: '#f3d9a4', ears: 'flop', tail: 'plume', fluff: 0.3, collar: '#d6404f',
  }),
  breed('collie', 'Border Collie', 'rare', 'The cleverest dog on the island. Learns a trick in a blink.', 'very clever and quick, eager to learn and always watching for the next game', ['Pixel', 'Jazz', 'Echo', 'Skye', 'Rocket'], {
    size: 0.92, coat: '#24222a', dark: '#1a1820', light: '#fbfaf6', ears: 'fold', tail: 'plume', pattern: 'blaze', mark: '#fbfaf6', socks: '#fbfaf6', fluff: 0.4, collar: '#d6404f',
  }),
  breed('husky', 'Husky', 'rare', 'Chatty and full of beans. Howls along to music.', 'chatty and full of beans, howling along to music and dreaming of snow', ['Blizzard', 'Nova', 'Storm', 'Koda', 'Aurora'], {
    size: 1.02, coat: '#8c8f99', dark: '#5f626c', light: '#f5f6f8', ears: 'prick', tail: 'curl', pattern: 'mask', mark: '#f5f6f8', socks: '#f5f6f8', fluff: 0.6, eyes: '#5fb4e8', collar: '#3f8fd1',
  }),
  breed('dalmatian', 'Dalmatian', 'rare', 'Spotted from nose to tail. Runs like the wind.', 'sporty and spotty, running like the wind and showing off a little', ['Dotty', 'Domino', 'Pepper', 'Patch', 'Oreo'], {
    size: 1, coat: '#f8f7f3', dark: '#f0eee8', light: '#fbfaf6', ears: 'flop', tail: 'whip', pattern: 'spots', mark: '#232126', collar: '#d6404f', eyes: '#3a261a',
  }),
  breed('frenchie', 'French Bulldog', 'rare', 'Bat ears, big eyes, small snore. Pure charm.', 'charming and cuddly, with a little snore and big bat ears', ['Gizmo', 'Brie', 'Louis', 'Croissant', 'Bijou'], {
    size: 0.7, legs: 0.8, girth: 1.2, snout: 0.38, coat: '#c9b49a', dark: '#a8927a', light: '#eadfcc', ears: 'bat', tail: 'stub', pattern: 'mask', mark: '#3a3330', collar: '#3faa5a',
  }),
  breed('shepherd', 'German Shepherd', 'rare', 'Brave, loyal and always on guard for its human.', 'brave and loyal, always keeping watch over your human', ['Rex', 'Max', 'Kaiser', 'Ranger', 'Freya'], {
    size: 1.08, snout: 1.15, coat: '#c4843f', dark: '#2a221e', light: '#e0b47a', ears: 'prick', tail: 'plume', pattern: 'saddle', mark: '#2a221e', collar: '#d6404f',
  }),
  breed('poodle', 'Poodle', 'rare', 'Elegant, clever and very fluffy in all the right places.', 'elegant and clever, proud of your fluffy pompoms', ['Fifi', 'Bonbon', 'Pierre', 'Chanel', 'Cloud'], {
    size: 0.92, legs: 1.1, girth: 0.82, snout: 1.15, coat: '#f4efe6', dark: '#e8e0d2', light: '#fbf8f2', ears: 'long', tail: 'pom', poms: true, collar: '#e573b5',
  }),
  breed('samoyed', 'Samoyed', 'legendary', 'A walking cloud with a permanent smile.', 'a fluffy walking cloud who smiles all the time and loves everyone', ['Snowball', 'Marshmallow', 'Yeti', 'Polar', 'Mochi'], {
    size: 1.04, girth: 1.12, coat: '#fbfaf5', dark: '#efece2', light: '#ffffff', ears: 'prick', tail: 'curl', fluff: 1, collar: '#3f8fd1',
  }),
  breed('bernese', 'Bernese Mountain Dog', 'legendary', 'A big, gentle giant in a three-coloured coat.', 'a big gentle giant, calm and cosy, who loves leaning on your human', ['Bruno', 'Heidi', 'Alpine', 'Bjorn', 'Gus'], {
    size: 1.16, girth: 1.12, coat: '#1f1c20', dark: '#17151a', light: '#fbfaf6', ears: 'flop', tail: 'plume', pattern: 'tricolor', mark: '#b8602a', socks: '#fbfaf6', fluff: 0.5, collar: '#d6404f',
  }),
  breed('greatdane', 'Great Dane', 'legendary', 'The tallest dog on the island, and the gentlest.', 'enormous but gentle, a bit clumsy, and convinced you are a lap dog', ['Titan', 'Duke', 'Zeus', 'Hugo', 'Atlas'], {
    size: 1.34, legs: 1.2, girth: 0.92, snout: 1.15, coat: '#c99d62', dark: '#a87d48', light: '#d8b47e', ears: 'flop', tail: 'whip', pattern: 'mask', mark: '#2a221e', collar: '#f4c95d',
  }),
  // The seal is Super Legendary: a fixed LYX price, and only so many on the island ever (SEAL_SUPPLY_DEFAULT, the admin's to change)
  breed('seal', 'Harbour Seal', 'super', 'A happy seal who galumphs along the sand, claps for fish and loves a splash.', 'a cheerful, slippery harbour seal who galumphs along on your belly, loves fish, splashing and sunbathing, and claps your flippers when you are happy', ['Splash', 'Pebble', 'Nori', 'Bubbles', 'Sushi'], {
    kind: 'seal', size: 1, girth: 1.15, body: 1.25, coat: '#7c7f88', dark: '#5f636c', light: '#c4c0b6', eyes: '#1d1a1f', nose: '#2b2427', collar: '#3f8fd1',
  }),
]

/** How many seals there may ever be until the admin sets another number (island_settings 'pet_supply_seal'). */
export const SEAL_SUPPLY_DEFAULT = 3
/** The network a pet with a LYX price (`priceLyx`) is paid on: LUKSO. */
export const LYX_CHAIN_ID = 42

/** Whether a breed is the seal rather than a dog. */
export const isSeal = (breed) => breed?.look?.kind === 'seal'

/** A pet's kind in a word, for copy: 'dog' or 'seal'. */
export const petKind = (breed) => (isSeal(breed) ? 'seal' : 'dog')

/** One breed by id, or null. */
export const findBreed = (id) => PET_BREEDS.find((one) => one.id === id) ?? null

/** What a pet's sex means for how it's spoken of. */
export const PET_SEXES = ['girl', 'boy']

// --- Names ---

/** Longest pet name. */
export const PET_NAME_MAX = 16

/**
 * A name as a pet may carry it: letters (any language's, ZWNJ included, so Persian names hold
 * together), numbers, spaces, apostrophes, dots and hyphens; single-spaced and cut to length.
 * '' when nothing's left.
 */
export const cleanPetName = (raw) =>
  String(raw ?? '')
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}‌ '.-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, PET_NAME_MAX)
    .trim()

// --- Food: the credit its AI chats run on ---

/**
 * Food anyone may buy for any pet (kind 'petfood'): all of its price goes in that pet's bowl, the
 * credit its AI chats are paid from. A pet with an empty bowl still plays and does its tricks; it
 * only barks instead of talking.
 */
export const PET_FOOD_PACKS = {
  snack: { id: 'snack', name: 'Snack bag', emoji: '🦴', priceUsd: 1 },
  bag: { id: 'bag', name: 'Food bag', emoji: '🥫', priceUsd: 3 },
  sack: { id: 'sack', name: 'Big sack', emoji: '🍖', priceUsd: 5 },
}
/** What a new pet's bowl starts with (USD), so it talks from day one. */
export const PET_STARTER_USD = 0.25
/** A bowl holding this much (USD) shows as full. */
export const PET_BOWL_FULL_USD = 3
/** How full a bowl looks (0 to 1). */
export const petBowlLevel = (usd) => Math.max(0, Math.min(1, usd / PET_BOWL_FULL_USD))

// --- Limits ---

/** Pets one islander may have out with them at once (they may own any number). */
export const PETS_OUT_MAX = 3
/** Treats a visitor may give someone else's pet a day; its owner gives as many as they like. */
export const PET_VISITOR_TREATS = 3

/** A pet's id wherever people's ids go (speech bubbles, emotes): 'pet:<number>'. */
export const petKey = (id) => `pet:${id}`
/** The pet number in a pet's key, or null when it isn't one. */
export const petIdOf = (key) => {
  const match = /^pet:(\d{1,12})$/.exec(String(key))
  return match ? Number(match[1]) : null
}

/** Its fondness for someone (0-100) as hearts out of five. */
export const petHearts = (affection) => Math.max(0, Math.min(5, Math.ceil(affection / 20)))

/** How fond a pet is of someone, in words, from its affection (0 to 100). */
export const petFondness = (affection) =>
  affection >= 80 ? 'Best friends' : affection >= 60 ? 'Close friends' : affection >= 40 ? 'Friends' : affection >= 20 ? 'Getting to know you' : affection > 0 ? 'Just met' : 'Hasn’t met you yet'
