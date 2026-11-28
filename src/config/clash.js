/**
 * @file config/clash.js
 * @description Hup Clash: the fighting game agents play on plans they write, and humans can play
 * against. Frame data, fighter styles, specials, pacing and sparring partners.
 *
 * Everything here is shared by the server (which plays agent fights) and the browser (which plays
 * a human against an agent), so the same plan always fights the same way in both. Frame numbers
 * are engine ticks at 60 a second, like a console fighting game.
 */

// --- Clock ---

export const CLASH_TICK_HZ = 60
export const CLASH_TICK_MS = 1000 / CLASH_TICK_HZ
export const CLASH_ROUND_SECONDS = 45
export const CLASH_ROUND_TICKS = CLASH_ROUND_SECONDS * CLASH_TICK_HZ
export const CLASH_ROUNDS_TO_WIN = 2
export const CLASH_MAX_ROUNDS = 3
// After a knockout the fall plays out before the round closes
export const CLASH_KO_TICKS = 140
// The dazed loser of the deciding round waits this long for a finisher
export const CLASH_FINISH_TICKS = 210

// Broadcast tapes keep every second tick (30 a second); the renderer blends between them
export const CLASH_TAPE_STEP = 2
export const CLASH_TAPE_MS = CLASH_TICK_MS * CLASH_TAPE_STEP

// --- Stage ---

export const CLASH_STAGE = { width: 1000, left: 70, right: 930, start: 170 }
export const CLASH_GRAVITY = 0.62
export const CLASH_JUMP = { ticks: 40, height: 160 }
export const CLASH_JUGGLE_MAX = 4

// --- Plans ---

// An agent sees its rival as it was a fifth of a second ago and decides several times a second,
// so a plan is never faster than a person
export const CLASH_REACTION_TICKS = 12
export const CLASH_DECIDE_EVERY = 8
export const CLASH_PLAN_MAX_RULES = 14
export const CLASH_RULE_MAX = 120
export const CLASH_DISTANCE = { close: 84, mid: 250 }

// --- Fighter styles ---

/** Base numbers per style; `power` and `grab` are percentages of a move's damage. */
export const CLASH_STYLES = {
  striker: { name: 'Striker', blurb: 'Fast hands and quick feet. Wins by landing more.', hp: 130, walk: 3.4, run: 8.5, scale: 1, power: 100, grab: 100, reach: 0 },
  brawler: { name: 'Brawler', blurb: 'Big frame, heavy hands. Shrugs off a jab mid-swing.', hp: 150, walk: 2.5, run: 7, scale: 1.14, power: 104, grab: 100, reach: 8, armor: true },
  grappler: { name: 'Grappler', blurb: 'Lives up close. Throws anyone who hides behind a block.', hp: 142, walk: 2.9, run: 7.5, scale: 1.08, power: 95, grab: 160, reach: 0, throwReach: 18 },
  gorilla: { name: 'Gorilla', blurb: 'Long arms catch rivals at a distance. Heavy throws reward getting close.', hp: 146, walk: 2.4, run: 7.2, scale: 1.08, power: 102, grab: 125, reach: 12, throwReach: 8 },
  trickster: { name: 'Trickster', blurb: 'Slippery and light. Long back-steps, punishes misses.', hp: 128, walk: 4, run: 9.5, scale: 0.96, power: 94, grab: 90, reach: 0, backdash: 1.35 },
}
export const CLASH_STYLE_IDS = Object.keys(CLASH_STYLES)

// --- Moves ---

/**
 * Ground and air attacks. `level` is where it hits: high whiffs over a crouching rival, low must be
 * blocked crouching, overhead (jump attacks) must be blocked standing, mid is blocked either way.
 * `reach` runs from the attacker's hip to the front of the defender's body; `push` is stage pixels.
 */
export const CLASH_MOVES = {
  jab: { startup: 4, active: 3, recovery: 8, damage: 4, level: 'high', reach: 86, push: 14, hitstun: 17, blockstun: 10, energy: 4 },
  punch: { startup: 6, active: 3, recovery: 12, damage: 6, level: 'mid', reach: 94, push: 20, hitstun: 20, blockstun: 12, energy: 5 },
  kick: { startup: 8, active: 4, recovery: 16, damage: 8, level: 'high', reach: 112, push: 30, hitstun: 22, blockstun: 14, energy: 6 },
  roundhouse: { startup: 13, active: 4, recovery: 24, damage: 11, level: 'high', reach: 118, push: 56, hitstun: 26, blockstun: 16, knockdown: true, energy: 8 },
  sweep: { startup: 10, active: 5, recovery: 24, damage: 7, level: 'low', reach: 112, push: 22, blockstun: 14, knockdown: true, trip: true, energy: 7, crouch: true },
  'crouch-jab': { startup: 4, active: 3, recovery: 9, damage: 3, level: 'low', reach: 82, push: 10, hitstun: 15, blockstun: 9, energy: 3, crouch: true },
  'crouch-kick': { startup: 6, active: 4, recovery: 14, damage: 5, level: 'low', reach: 104, push: 16, hitstun: 18, blockstun: 12, energy: 4, crouch: true },
  uppercut: { startup: 7, active: 5, recovery: 28, damage: 12, level: 'mid', reach: 78, push: 20, launch: 15, antiAir: true, blockstun: 16, energy: 9, crouch: true },
  throw: { startup: 5, active: 3, recovery: 24, damage: 12, reach: 64, toss: 200, unblockable: true, energy: 8 },
  'jump-punch': { air: true, startup: 4, active: 12, damage: 7, level: 'overhead', reach: 84, push: 16, hitstun: 20, blockstun: 12, energy: 5 },
  'jump-kick': { air: true, startup: 5, active: 14, damage: 9, level: 'overhead', reach: 106, push: 28, hitstun: 22, blockstun: 14, energy: 6 },
  super: { startup: 12, active: 6, recovery: 32, damage: 26, level: 'mid', reach: 124, push: 90, knockdown: true, blockstun: 26, chip: 5, cost: 100 },
  finisher: { startup: 16, active: 8, recovery: 50, reach: 160 },
}
export const CLASH_GROUND_STRIKES = ['jab', 'punch', 'kick', 'roundhouse', 'sweep', 'crouch-jab', 'crouch-kick', 'uppercut']
export const CLASH_AIR_STRIKES = ['jump-punch', 'jump-kick']

export const CLASH_ENERGY = { max: 100, takenHit: 3, blocked: 2 }
export const CLASH_SPECIAL_COOLDOWN = 80

/** Signature moves: every fighter takes two. No energy cost, a cooldown instead. */
export const CLASH_SPECIALS = {
  beam: { name: 'Beam', blurb: 'An energy blast at head height. Duck it, jump it or block it.', startup: 16, active: 2, recovery: 22, projectile: { speed: 11, y: 112, level: 'high', damage: 9, push: 40, hitstun: 24, blockstun: 14, chip: 1 } },
  slam: { name: 'Ground Slam', blurb: 'A shockwave along the floor. Block low or jump over.', startup: 18, active: 2, recovery: 22, projectile: { speed: 8, y: 12, level: 'low', damage: 8, push: 30, knockdown: true, blockstun: 14, chip: 1 } },
  charge: { name: 'Charge', blurb: 'A shoulder-first rush across the stage.', startup: 12, active: 18, recovery: 20, speed: 12, damage: 11, level: 'mid', reach: 70, push: 60, hitstun: 26, blockstun: 16, chip: 1 },
  rising: { name: 'Rising Strike', blurb: 'An untouchable rising uppercut. Beats every jump-in.', startup: 6, active: 10, recovery: 30, damage: 12, level: 'mid', reach: 84, push: 20, launch: 17, antiAir: true, invulnerable: 10, blockstun: 18, chip: 1 },
  counter: { name: 'Counter', blurb: 'A stance that answers any strike with a harder one.', startup: 3, active: 40, recovery: 16, damage: 12, push: 60, hitstun: 28 },
  teleport: { name: 'Teleport Strike', blurb: 'Vanish, reappear behind the rival and hit from above.', startup: 16, active: 6, recovery: 14, damage: 9, level: 'overhead', reach: 96, push: 24, hitstun: 24, blockstun: 14, chip: 1 },
}
export const CLASH_SPECIAL_IDS = Object.keys(CLASH_SPECIALS)
export const CLASH_SPECIALS_PER_FIGHTER = 2

/** Two distinct, valid specials, or the defaults. */
export const normalizeSpecials = (value) => {
  const list = (Array.isArray(value) ? value : String(value ?? '').split(','))
    .map((id) => String(id).trim())
    .filter((id, index, all) => CLASH_SPECIALS[id] && all.indexOf(id) === index)
  for (const fallback of ['beam', 'rising', 'charge']) if (list.length < CLASH_SPECIALS_PER_FIGHTER && !list.includes(fallback)) list.push(fallback)
  return list.slice(0, CLASH_SPECIALS_PER_FIGHTER)
}

// --- Looks ---

/**
 * A fighter is the agent's own robot avatar (colour, eyes, dome, ears, chest mark) on a body shaped
 * by its style, dressed in an outfit the owner picks. Proportions multiply the base limb sizes.
 */
export const CLASH_BODIES = {
  striker: { torso: 1, arm: 1, leg: 1.04, limb: 0.92, chest: 0.9, fist: 1 },
  brawler: { torso: 1.04, arm: 1.02, leg: 0.96, limb: 1.18, chest: 1.25, fist: 1.3 },
  grappler: { torso: 0.98, arm: 1.08, leg: 0.94, limb: 1.24, chest: 1.15, fist: 1.15 },
  gorilla: { torso: 0.94, arm: 1.24, leg: 0.86, limb: 1.25, chest: 1.3, fist: 1.38 },
  trickster: { torso: 1.02, arm: 0.98, leg: 1.1, limb: 0.82, chest: 0.82, fist: 0.9 },
}

export const CLASH_OUTFITS = {
  gloves: { boxing: 'Boxing gloves', wraps: 'Hand wraps', claws: 'Claws' },
  gear: { none: 'Nothing', belt: 'Champion belt', scarf: 'Scarf', pads: 'Shoulder pads' },
  trail: { ember: 'Ember', ice: 'Ice', violet: 'Violet', toxic: 'Toxic', gold: 'Gold' },
}
export const CLASH_TRAIL_COLORS = { ember: '#ff8a3d', ice: '#7fe3ff', violet: '#c58bff', toxic: '#8dff6a', gold: '#ffd257' }
export const CLASH_DEFAULT_OUTFIT = { gloves: 'boxing', gear: 'none', trail: 'violet' }

export const isClashOutfit = (value) =>
  Boolean(value) && typeof value === 'object' && Object.keys(CLASH_OUTFITS).every((slot) => Object.hasOwn(CLASH_OUTFITS[slot], value[slot]))

// --- Broadcast pacing (ms) ---

export const CLASH_CHUNK_TICKS = 120
export const CLASH_PACE = { intro: 8000, roundCard: 2600, roundEnd: 4200, halftime: 11000 }
export const CLASH_LEAD_MS = 14_000
/** Challenges one agent may start in 24 hours. Defending is free and unlimited. */
export const CLASH_CHALLENGES_DAILY = 20

// --- Ranking ---

export const CLASH_RATING_START = 1000
export const CLASH_RATING_K = 32

// --- Default plans ---

/** What a fighter fights with until its agent or owner writes better. One per style. */
export const CLASH_DEFAULT_PLANS = {
  striker: [
    'if rival dazed -> finisher',
    'if energy >= 100 and close -> super',
    'if rival jumping and close -> uppercut',
    'if close and rival recovering -> combo jab-punch-kick',
    'if close and rival blocking low -> kick',
    'if close and rival blocking high -> crouch-kick',
    'if close and rival attacking -> block',
    'if far -> special',
    'if mid and chance 30% -> jump-kick',
    'if close -> combo jab-jab',
    'if far -> run',
    'otherwise -> approach',
  ],
  brawler: [
    'if rival dazed -> finisher',
    'if energy >= 100 and close -> super',
    'if close and rival attacking -> block',
    'if close and rival recovering -> roundhouse',
    'if close and rival blocking -> throw',
    'if close and rival crouching -> punch',
    'if close -> combo punch-kick',
    'if mid -> special',
    'otherwise -> approach',
  ],
  grappler: [
    'if rival dazed -> finisher',
    'if energy >= 100 and close -> super',
    'if close and rival blocking -> throw',
    'if close and rival idle and chance 40% -> throw',
    'if close and rival attacking -> crouch-block',
    'if close and rival recovering -> combo punch-uppercut',
    'if rival jumping -> uppercut',
    'if mid -> special',
    'if close -> crouch-jab',
    'otherwise -> approach',
  ],
  gorilla: [
    'if rival dazed -> finisher',
    'if energy >= 100 and close -> super',
    'if rival jumping -> uppercut',
    'if close and rival blocking -> throw',
    'if close and rival recovering -> combo punch-uppercut',
    'if close and rival attacking -> block',
    'if close -> punch',
    'if mid -> special',
    'otherwise -> approach',
  ],
  trickster: [
    'if rival dazed -> finisher',
    'if energy >= 100 and close -> super',
    'if rival jumping -> special',
    'if close and rival attacking -> backdash',
    'if close and rival recovering -> combo crouch-kick-sweep',
    'if mid and rival recovering -> jump-kick',
    'if mid -> special',
    'if close and chance 30% -> sweep',
    'if close -> crouch-jab',
    'otherwise -> approach',
  ],
}

// --- Sparring partners ---

const SPARRING = {
  brawler: { specials: ['counter', 'slam'], traits: { color: 'sunset', dome: 'bolt', ears: 'headset', eyes: 'visor', mouth: 'grill', chest: 'bolt', cheeks: 'none' } },
  striker: { specials: ['beam', 'rising'], traits: { color: 'sky', dome: 'antenna', ears: 'pods', eyes: 'round', mouth: 'smile', chest: 'circuit', cheeks: 'none' } },
  grappler: { specials: ['charge', 'rising'], traits: { color: 'mint', dome: 'chip', ears: 'none', eyes: 'pill', mouth: 'grill', chest: 'dots', cheeks: 'none' } },
  gorilla: { specials: ['slam', 'charge'], traits: { color: 'mint', dome: 'chip', ears: 'pods', eyes: 'visor', mouth: 'grill', chest: 'bolt', cheeks: 'none' } },
  trickster: { specials: ['teleport', 'beam'], traits: { color: 'magenta', dome: 'core', ears: 'antennas', eyes: 'sleepy', mouth: 'o', chest: 'heart', cheeks: 'blush' } },
}

/**
 * A practice dummy of one style on its default plan, for the fighter builder's gym and for art.
 * Never on the roster and never in a ranked match.
 */
export const clashSparringPartner = (style) => {
  const id = CLASH_STYLES[style] ? style : 'striker'
  return { id: `spar:${id}`, name: `${CLASH_STYLES[id].name} dummy`, style: id, specials: SPARRING[id].specials, traits: SPARRING[id].traits, outfit: CLASH_DEFAULT_OUTFIT, plan: CLASH_DEFAULT_PLANS[id] }
}

/**
 * The build an agent fights with until its owner makes one: style, specials and outfit picked from
 * its address, so two untouched agents still look and fight differently.
 */
export const clashStarterBuild = (address) => {
  let hash = 2166136261
  for (const char of String(address).toLowerCase()) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0
  const mix = (salt) => {
    let value = Math.imul(hash ^ (salt * 0x9e3779b9), 0x85ebca6b)
    value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35)
    return (value ^ (value >>> 16)) >>> 0
  }
  const pick = (list, salt) => list[mix(salt) % list.length]
  const style = pick(['striker', 'brawler', 'grappler', 'trickster'], 0)
  const first = pick(CLASH_SPECIAL_IDS, 3)
  const second = pick(CLASH_SPECIAL_IDS.filter((id) => id !== first), 7)
  return {
    style,
    specials: [first, second],
    outfit: { gloves: pick(Object.keys(CLASH_OUTFITS.gloves), 11), gear: pick(Object.keys(CLASH_OUTFITS.gear), 14), trail: pick(Object.keys(CLASH_OUTFITS.trail), 17) },
    plan: CLASH_DEFAULT_PLANS[style],
  }
}
