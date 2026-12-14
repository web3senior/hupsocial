/**
 * @file components/island/localsWorld.js
 * @description The island's regulars: Mara the fisher, Kai the surfer and Juno the gardener, who
 * walk their own corners of Hup Island, and Luna the dancer and Rio the host at the Hup Club, all greet the people they know, chat and remember
 * what they're told. What their brain in the presence server (server/islandLocals.mjs) and the page
 * (Locals, LocalCard, Walker) agree on: who they are, where they live, how they look (an islander
 * figure like the players', the same for everyone), the ground they keep to and how well they know
 * someone. Pure, and loaded by plain Node too, so imports carry their file extension.
 */

import { DOG_HOME } from './dogWorld.js'
import { CLUB, CLUB_FLOOR, OFFICE, TRADER, clubAt, footingAt, insideSolid, islandProps, mainInland } from './terrain.js'

/** Every regular's id starts with this, so it never meets a player's (w:… or g:…) or Coco's. */
export const LOCAL_PREFIX = 'npc:'
export const isLocal = (id) => typeof id === 'string' && id.startsWith(LOCAL_PREFIX)

/**
 * Who they are. `home` is the middle of the corner they keep to and `roam` how far from it they
 * stray. `gender` and `style` are their figure (islanderFigure's style text: skin, hair colour and
 * outfit colour by index, then hair, top and bottom, and Closet items such as a hat). `emoji` stands in for a picture on their
 * card; `pastime` is what they do now and then when nobody needs them (`pastimeChance` how often
 * they pick it, when it isn't the usual now and then). `ground: 'club'` keeps them on the Hup Club's
 * floor instead of the main island. `adult` lets them talk flirty with islanders who said they're 18+;
 * `kiss` lets someone with a drink from the club's bar running kiss them.
 */
export const LOCALS = [
  {
    id: 'npc:mara',
    name: 'Mara',
    role: 'Fisher',
    emoji: '🎣',
    about: 'Mends her nets on the beach past Trader Pete’s stall and takes the fishing boat out from the pier. Knows the tides, the weather and every gull.',
    gender: 'girl',
    style: 's=3;c=3;o=7;h=ponytail;t=tee;b=shorts;a=bucket',
    home: { x: -41.3, z: 59 },
    roam: 12,
    pastime: null,
  },
  {
    id: 'npc:kai',
    name: 'Kai',
    role: 'Surfer',
    emoji: '🏄',
    about: 'Lives on the east beach, between the waves and a good long nap in the sun. Everybody is “friend” to Kai.',
    gender: 'boy',
    style: 's=4;c=5;o=1;h=curls;t=shirtless;b=board',
    home: { x: 45.9, z: 26.5 },
    roam: 14,
    pastime: 'sunbathe',
  },
  {
    id: 'npc:juno',
    name: 'Juno',
    role: 'Gardener',
    emoji: '🌺',
    about: 'Looks after the meadows and the flowers, and helps at the little farm, where every hen has a name. Knows which glowing mushrooms play tricks.',
    gender: 'girl',
    style: 's=1;c=1;o=4;h=bun;t=tank;b=denim;a=sunhat;j=aloha4',
    home: { x: 12, z: 22 },
    roam: 10,
    pastime: null,
  },
  {
    id: 'npc:luna',
    name: 'Luna',
    role: 'Dancer',
    emoji: '💃',
    about: 'Dances in the middle of the Hup Club’s floor from the first beat to the last. Knows every DJ who’s played and every move they made the crowd do.',
    gender: 'girl',
    style: 's=2;c=9;o=11;h=waves;t=bikini;b=tie',
    home: clubAt(0, 0.4),
    roam: 2.4,
    pastime: 'dance',
    pastimeChance: 0.85,
    ground: 'club',
    kiss: true,
  },
  {
    id: 'npc:rio',
    name: 'Rio',
    role: 'Club host',
    emoji: '🍸',
    about: 'Runs the Hup Club’s door and floor: welcomes everyone in, knows who’s on the decks and the best cocktail on the island. A shameless flirt with the grown-ups.',
    gender: 'boy',
    style: 's=4;c=0;o=7;h=quiff;t=shirtless;b=chino',
    home: clubAt(1.5, 4.6),
    roam: 3.2,
    pastime: 'dance',
    pastimeChance: 0.12,
    ground: 'club',
    adult: true,
    kiss: true,
  },
]

export const findLocal = (id) => LOCALS.find((local) => local.id === id) ?? null

/**
 * What the admin writes for them to know (island_local_knowledge), added to their AI prompt: one
 * text every regular knows, under this key, and one each, under their short id (mara, kai, juno).
 */
export const LOCAL_KNOWLEDGE_ALL = 'all'
export const LOCAL_KNOWLEDGE_MAX = 2000
/** The keys the admin can write under: everyone's, then each regular's. */
export const LOCAL_KNOWLEDGE_KEYS = [LOCAL_KNOWLEDGE_ALL, ...LOCALS.map((local) => local.id.slice(LOCAL_PREFIX.length))]

/** A stroll, in metres a second: slower than a player walks, as befits someone at home. */
export const LOCAL_SPEED = 1.3

// Half a body's width, kept between them and anything solid
const WAIST = 0.35
let places = null
/**
 * Places they walk round rather than through: the farm in the meadow, the straw huts, the trader's
 * stall, the real estate office and Coco's kennel. Worked out once, on first use.
 */
const keepOut = () => {
  if (places) return places
  const { farm, huts } = islandProps()
  places = [
    { x: farm.x, z: farm.z, r: 6.5 * (farm.size ?? 1) },
    // A hut is a 4 × 3.4 m box under an overhanging roof
    ...huts.map((hut) => ({ x: hut.x, z: hut.z, r: 3 * (hut.size ?? 1) })),
    { x: TRADER.x, z: TRADER.z, r: 3.5 },
    { x: OFFICE.x, z: OFFICE.z, r: 4.5 },
    { x: DOG_HOME.x, z: DOG_HOME.z, r: 1.6 },
  ]
  return places
}

/**
 * Whether a regular may stand at (x, z): the main island's dry land, clear of the waterline, below
 * the volcano's slopes and out of the island's solid things and the places above, the way the
 * beach-goers keep to it. The club's own (`def.ground` 'club') keep to its floor instead.
 */
export function localGround(x, z, def = null) {
  if (def?.ground === 'club') return Math.hypot(x - CLUB.x, z - CLUB.z) < CLUB_FLOOR.r - 0.7 && !insideSolid(x, z, WAIST)
  if (mainInland(x, z) < 2.5 || insideSolid(x, z, WAIST)) return false
  if (keepOut().some((place) => Math.hypot(x - place.x, z - place.z) < place.r)) return false
  const footing = footingAt(x, z)
  return Boolean(footing && !footing.swim && footing.y >= 0.08 && footing.y <= 3.5)
}

/** The height a regular stands at, at (x, z). */
export const localY = (x, z) => footingAt(x, z)?.y ?? 0

/** How well a regular knows someone (0-100), as hearts out of five. */
export const localHearts = (affection) => Math.max(0, Math.min(5, Math.ceil(affection / 20)))

/** How well a regular knows someone, in a word or two. */
export const localFondness = (affection) =>
  affection >= 80 ? 'Old friends' : affection >= 60 ? 'Good friends' : affection >= 40 ? 'Friends' : affection >= 20 ? 'Getting to know you' : affection > 0 ? 'Just met' : 'Hasn’t met you yet'
