/**
 * @file components/island/terrain.js
 * @description The shape of Hup Island, as pure functions shared by what's drawn and where you can
 * walk: one main island with lobed beaches and a green hill, open to everyone, ringed by mini
 * islands people own (an inner Lagoon ring and an outer Reef ring, on bridges), the Lighthouse
 * Rock, a pier out to sea and the club's island with its bridge. Sea level is y = 0; `heightAt` is the land (or sea floor)
 * under any point, `groundAt` the height a walker stands at there, or undefined where the water
 * is too deep to wade (`footingAt` lets you swim there). Props (palms, umbrellas, rocks, huts) are placed from a fixed seed, so
 * every visitor sees the same island.
 */

// --- Shape ---

/** The main island's shoreline radius at bearing `angle` (radians). */
const MAIN_RADIUS = (angle) => 64 + 9 * Math.sin(3 * angle + 1.1) + 5.5 * Math.sin(5 * angle + 2.3) + 3 * Math.sin(9 * angle + 0.4)

/** The Lighthouse Rock: a public islet, the one place in the island rings nobody owns. */
const LIGHTHOUSE_ANGLE = Math.atan2(-112, 18)
export const ISLETS = [{ name: 'Lighthouse Rock', x: 18, z: -112, radius: 12.5, peak: 3.2 }]

/**
 * The club's island (HupClub): out past the Reef ring beside the pier, on the side where visitors
 * arrive, reached by its own long bridge (CLUB_BRIDGE) through a gap in the rings that keeps clear
 * of every plot. `facing` points from it back to the main island; the club floor's middle sits
 * `back` metres behind the island's, leaving room at its front for the gate where the bridge lands.
 */
const CLUB_ISLAND_ANGLE = (115 * Math.PI) / 180
const CLUB_ISLAND_OUT = 175
export const CLUB_ISLAND = {
  x: Math.cos(CLUB_ISLAND_ANGLE) * CLUB_ISLAND_OUT,
  z: Math.sin(CLUB_ISLAND_ANGLE) * CLUB_ISLAND_OUT,
  r: 15.5,
  back: 2,
  facing: Math.atan2(-Math.cos(CLUB_ISLAND_ANGLE), -Math.sin(CLUB_ISLAND_ANGLE)),
}
/** The club island's shoreline radius at bearing `angle` (radians) from its middle. */
const clubIslandShore = (angle) => CLUB_ISLAND.r + 0.8 * Math.sin(3 * angle + 0.6) + 0.5 * Math.sin(5 * angle + 2.1)

/** The pier: straight out from the south beach. */
const PIER_ANGLE = Math.PI / 2 + 0.25

// --- Mini islands: the land people buy and decorate ---

/** A mini island's shoreline radius: a flat lawn on a low bank, ringed by golden beach. */
export const MINI_RADIUS = 12
/**
 * How far from its centre a mini island can be built on, in metres: the lawn and the beach round it
 * down to just short of the water (the shore never comes closer than 10.8 m), so a crab or a
 * deck chair can sit by the sea.
 */
export const PLOT_RADIUS = 10.2
/** How far out from the main island's shore a Lagoon island's centre stands, and a Reef island's beyond that. */
const LAGOON_OUT = 30
const REEF_OUT = 40
const LAGOON_SLOTS = 14
const REEF_SLOTS = 24

const angleGap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))

/**
 * The mini islands, numbered once and for good (they become NFT token ids later): the Lagoon ring
 * first, going round from the Lighthouse Rock, then the Reef ring. The Lagoon ring shares its
 * spacing with the Lighthouse Rock and leaves the pier's lane open; a Reef island only stands
 * where a bridge can reach it from the Lagoon ring.
 */
function makeMinis() {
  const minis = []
  const at = (angle, out, tier) => {
    const ring = MAIN_RADIUS(angle) + out
    return { id: minis.length + 1, x: Math.cos(angle) * ring, z: Math.sin(angle) * ring, tier, angle }
  }
  for (let k = 1; k < LAGOON_SLOTS; k++) {
    const angle = LIGHTHOUSE_ANGLE + (k / LAGOON_SLOTS) * Math.PI * 2
    if (angleGap(angle, PIER_ANGLE) < 0.3) continue
    minis.push(at(angle, LAGOON_OUT, 'lagoon'))
  }
  const anchors = [...minis, { x: ISLETS[0].x, z: ISLETS[0].z }]
  for (let k = 0; k < REEF_SLOTS; k++) {
    const angle = LIGHTHOUSE_ANGLE + ((k + 0.5) / REEF_SLOTS) * Math.PI * 2
    const reef = at(angle, LAGOON_OUT + REEF_OUT, 'reef')
    if (anchors.every((anchor) => Math.hypot(anchor.x - reef.x, anchor.z - reef.z) > 62)) continue
    minis.push(reef)
  }
  return minis
}

const MINIS = makeMinis()

/**
 * The sandbanks that make each mini island its own shape: one or two low spits of sand
 * reaching out past the round shore, at bearings and sizes fixed by the island's number. They only
 * ever add land outside the shore, so an owner's buildable circle (PLOT_RADIUS) is never touched.
 */
const MINI_LOBES = new Map()
const lobesOf = (mini) => {
  if (!MINI_LOBES.has(mini.id)) {
    const count = 1 + (mini.id % 3 === 0 ? 1 : 0)
    MINI_LOBES.set(
      mini.id,
      Array.from({ length: count }, (_, k) => ({
        angle: mini.id * 2.399 + k * 2.6,
        reach: 2.6 + ((mini.id * 7 + k * 3) % 5) * 0.45,
      })),
    )
  }
  return MINI_LOBES.get(mini.id)
}

/** How far a mini island's sandbanks push its shore out at a bearing from its centre. */
const lobeReach = (mini, angle) =>
  lobesOf(mini).reduce((most, lobe) => Math.max(most, lobe.reach * Math.max(0, Math.cos(angle - lobe.angle)) ** 6), 0)

/**
 * Each mini island's broad beach: a low crescent of sand fanning out on the side across from its
 * first sandbank, wider on some islands than others. Like the sandbanks, it only adds land.
 */
const fanOf = (mini) => ({ angle: mini.id * 2.399 + Math.PI + (((mini.id * 3) % 5) - 2) * 0.3, reach: 1.5 + ((mini.id * 5) % 4) * 0.3 })

/** How far a mini island's broad beach pushes its shore out at a bearing from its centre. */
const fanReach = (mini, angle) => {
  const fan = fanOf(mini)
  return fan.reach * Math.max(0, Math.cos(angle - fan.angle)) ** 2
}

/** A mini island's shore without its sandbanks and beach: a gentle wobble, never closer in than 10.8 m. */
const coreShore = (mini, angle) => MINI_RADIUS + 0.8 * Math.sin(3 * angle + mini.id * 1.7) + 0.4 * Math.sin(5 * angle + mini.id)

/** A mini island's shoreline radius at a bearing from its centre: its wobble plus its sandbanks and broad beach, never round. */
const miniShore = (mini, angle) => coreShore(mini, angle) + Math.max(lobeReach(mini, angle), fanReach(mini, angle))

/**
 * Where each bridge comes ashore on a mini island, as bearings from its middle (every bridge lands
 * `MINI_RADIUS - 3` metres from the middle of the islands it joins).
 */
const LANDINGS = new Map()
const landingsOf = (mini) => {
  if (!LANDINGS.has(mini.id)) {
    const bearings = []
    for (const bridge of BRIDGES) {
      for (const end of [bridge.start, bridge.end]) {
        if (Math.hypot(end.x - mini.x, end.z - mini.z) < MINI_RADIUS - 1) bearings.push(Math.atan2(end.z - mini.z, end.x - mini.x))
      }
    }
    LANDINGS.set(mini.id, bearings)
  }
  return LANDINGS.get(mini.id)
}

/** Where a bridge's planks come down: the lawn's bank is met there, halfway up, at the deck's own height. */
const LANDING_REACH = MINI_RADIUS - 3

/**
 * How far from its middle a mini island's lawn reaches at a bearing: a beach of its own width in from
 * the shore (wider one side, narrower the other), drawn in to meet each bridge where it lands so you
 * step off the planks onto the grass's bank.
 */
const turfEdge = (mini, angle) => {
  let edge = coreShore(mini, angle) - (2.5 + 0.6 * Math.sin(2 * angle + mini.id * 2.3) + 0.3 * Math.sin(7 * angle + mini.id * 0.6))
  for (const landing of landingsOf(mini)) edge += (LANDING_REACH - edge) * (1 - smooth(0.18, 0.42, angleGap(angle, landing)))
  return edge
}

/** How far from a mini island's middle its land and the shelf of shallows round it reach. */
const MINI_REACH = MINI_RADIUS + 24

/**
 * The mini island ground at (x, z), for painting it: `inland`, how far inside its shore (positive
 * on its sand, negative out in the water, -Infinity far from every mini island), and `turf`, how far
 * inside its lawn's edge (negative on the beach). Taken from the island whose shore it's furthest inside.
 */
export function miniGround(x, z) {
  let plotId = null
  let inland = -Infinity
  let turf = -Infinity
  for (const mini of MINIS) {
    const dx = x - mini.x
    const dz = z - mini.z
    if (Math.abs(dx) > MINI_RADIUS + 12 || Math.abs(dz) > MINI_RADIUS + 12) continue
    const angle = Math.atan2(dz, dx)
    const r = Math.hypot(dx, dz)
    const here = miniShore(mini, angle) - r
    if (here <= inland) continue
    inland = here
    plotId = mini.id
    turf = turfEdge(mini, angle) - r
  }
  return { inland, turf, plotId }
}

/**
 * How high a bridge's arch rises over its ends at the middle, in metres: enough for a rowboat (and
 * its rower) to pass under it over the water.
 */
export const ARCH_RISE = 1.6

/** How far across the middle of a round landing where two bridges cross, and how far along each bridge it levels out to meet it. */
export const CROSSING_RADIUS = 3
const CROSSING_EASE = 4
/** How far below a landing's floor the planks of the bridges running into it level out, so the floor covers them. */
const CROSSING_STEP = 0.05

/**
 * The walking height of a deck `t` of the way along it (0 to 1): flat for the pier, an arch for a
 * bridge, low at its ends and high over the water between them, levelling out where it runs into a
 * landing it crosses another bridge on (CROSSINGS).
 */
export const deckHeight = (deck, t) => {
  const along = Math.max(0, Math.min(1, t))
  let y = deck.deck + (deck.arch ?? 0) * Math.sin(Math.PI * along) ** 0.7
  for (const level of deck.levels ?? []) {
    const away = Math.abs(along - level.t) * level.length
    y += (level.y - y) * (1 - smooth(CROSSING_RADIUS, CROSSING_RADIUS + CROSSING_EASE, away))
  }
  return y
}

/** A wooden bridge from circle `a` to circle `b`, landing `into` metres inside each shore, arched over the water. */
const bridgeBetween = (a, aRadius, b, bRadius, into = 3) => {
  const length = Math.hypot(b.x - a.x, b.z - a.z)
  const dx = (b.x - a.x) / length
  const dz = (b.z - a.z) / length
  return {
    start: { x: a.x + dx * Math.max(0, aRadius - into), z: a.z + dz * Math.max(0, aRadius - into) },
    end: { x: b.x - dx * (bRadius - into), z: b.z - dz * (bRadius - into) },
    width: 2.6,
    deck: 0.9,
    arch: ARCH_RISE,
  }
}

/** From the main island's beach straight out to a circle. */
const bridgeFromMain = (to, toRadius) => {
  const angle = Math.atan2(to.z, to.x)
  const start = { x: Math.cos(angle) * (MAIN_RADIUS(angle) - 6), z: Math.sin(angle) * (MAIN_RADIUS(angle) - 6) }
  return bridgeBetween(start, 0, to, toRadius)
}

/**
 * The bridges out to the Lighthouse and the plots (main island to each Lagoon island, each Reef
 * island in to its nearest). They were taken down when the club came and put back after; their
 * lines lay out the island's seeded props and dig spots all along, so nothing moved either time.
 */
export const BRIDGES = (() => {
  const lagoon = MINIS.filter((mini) => mini.tier === 'lagoon')
  const rock = { ...ISLETS[0], angle: LIGHTHOUSE_ANGLE }
  const reach = (spot) => (spot === rock ? rock.radius - 2 : MINI_RADIUS)
  const bridges = [bridgeFromMain(rock, reach(rock)), ...lagoon.map((mini) => bridgeFromMain(mini, MINI_RADIUS))]
  for (const mini of MINIS.filter((entry) => entry.tier === 'reef')) {
    const distance = (anchor) => Math.hypot(anchor.x - mini.x, anchor.z - mini.z)
    const nearest = [...lagoon, rock].reduce((best, anchor) => (distance(anchor) < distance(best) ? anchor : best))
    bridges.push(bridgeBetween(nearest, reach(nearest), mini, MINI_RADIUS))
  }
  return bridges
})()

/**
 * The club island's bridge, from the main island's arrival beach out through a gap in the rings.
 * Kept out of BRIDGES so nothing seeded off them (props, dig spots) moved when the club came.
 */
export const CLUB_BRIDGE = bridgeFromMain(CLUB_ISLAND, CLUB_ISLAND.r)

/** Where two decks' middle lines cross, `{ x, z, a, b }` (how far along each, 0 to 1), or null. */
const crossingOf = (one, other) => {
  const ax = one.end.x - one.start.x
  const az = one.end.z - one.start.z
  const bx = other.end.x - other.start.x
  const bz = other.end.z - other.start.z
  const across = ax * bz - az * bx
  if (Math.abs(across) < 1e-9) return null
  const gx = other.start.x - one.start.x
  const gz = other.start.z - one.start.z
  const a = (gx * bz - gz * bx) / across
  const b = (gx * az - gz * ax) / across
  if (a <= 0 || a >= 1 || b <= 0 || b >= 1) return null
  return { x: one.start.x + ax * a, z: one.start.z + az * a, a, b }
}

/**
 * The round landings where the club's bridge crosses a plot's bridge (it was laid while the plots'
 * bridges were down, and one of them came back across it): `{ x, z, y, r, decks }`, its floor `y` up
 * at the higher of the two bridges there. Both bridges level out to run into it (`levels`, read by
 * deckHeight), so neither passes through the other; their lines, which seed the island, don't move.
 */
export const CROSSINGS = BRIDGES.flatMap((bridge) => {
  const hit = crossingOf(CLUB_BRIDGE, bridge)
  if (!hit) return []
  const y = Math.max(deckHeight(CLUB_BRIDGE, hit.a), deckHeight(bridge, hit.b)) + CROSSING_STEP
  for (const [deck, t] of [
    [CLUB_BRIDGE, hit.a],
    [bridge, hit.b],
  ]) {
    deck.levels = [...(deck.levels ?? []), { t, y: y - CROSSING_STEP, length: Math.hypot(deck.end.x - deck.start.x, deck.end.z - deck.start.z) }]
  }
  return [{ x: hit.x, z: hit.z, y, r: CROSSING_RADIUS, decks: [CLUB_BRIDGE, bridge] }]
})

const pierStart = { x: Math.cos(PIER_ANGLE) * (MAIN_RADIUS(PIER_ANGLE) - 4), z: Math.sin(PIER_ANGLE) * (MAIN_RADIUS(PIER_ANGLE) - 4) }
export const PIER = {
  start: pierStart,
  end: { x: pierStart.x + Math.cos(PIER_ANGLE) * 34, z: pierStart.z + Math.sin(PIER_ANGLE) * 34 },
  width: 3.4,
  deck: 1.1,
}

/**
 * The boatyard: Sam the boatwright mending an upturned rowboat on the beach beside the pier, near the
 * water's edge on the side the rowboat is tied up (boatWorld DOCK), `facing` the boat's length along
 * the pier. Sam stands on its landward side, `sam` facing the boat. Within BOATYARD_REACH of Sam,
 * his boat shop opens.
 */
export const BOATYARD = (() => {
  const dx = PIER.end.x - PIER.start.x
  const dz = PIER.end.z - PIER.start.z
  const length = Math.hypot(dx, dz)
  const along = { x: dx / length, z: dz / length }
  const across = { x: -along.z, z: along.x }
  const at = (t, out) => ({ x: PIER.start.x + along.x * t + across.x * out, z: PIER.start.z + along.z * t + across.z * out })
  // Down the beach from Trader Pete's stall, clear of it
  const boat = at(7.5, 7.4)
  const sam = at(7.5, 8.55)
  return { ...boat, facing: Math.atan2(along.x, along.z), sam: { ...sam, facing: Math.atan2(-across.x, -across.z) } }
})()
export const BOATYARD_REACH = 3

// --- The pirates' island: Skull Cove ---

/**
 * The pirates' hideout, far out on the horizon past the Reef ring (a long row from anywhere) on
 * the far side from the pier, facing the main island between two Reef islands. It's laid out in its own frame: +z (front) toward the main
 * island's middle, +x to the right seen from there. Reached only by boat (or a long swim).
 */
const SKULL_COVE_ANGLE = -0.87
const SKULL_COVE_OUT = 262
const SKULL_COVE_AT = { x: Math.cos(SKULL_COVE_ANGLE) * SKULL_COVE_OUT, z: Math.sin(SKULL_COVE_ANGLE) * SKULL_COVE_OUT }
const coveFront = (() => {
  const length = Math.hypot(SKULL_COVE_AT.x, SKULL_COVE_AT.z)
  return { x: -SKULL_COVE_AT.x / length, z: -SKULL_COVE_AT.z / length }
})()
export const SKULL_COVE = { ...SKULL_COVE_AT, facing: Math.atan2(coveFront.x, coveFront.z) }
/**
 * The square of land and sea floor drawn round the cove (it lies outside the main island's tile),
 * `size` metres across, centred on it.
 */
export const COVE_PATCH = { x: SKULL_COVE_AT.x, z: SKULL_COVE_AT.z, size: 72 }

/** A point in the cove's own frame, on the map. */
export const coveAt = (x, z) => ({
  x: SKULL_COVE.x + x * coveFront.z + z * coveFront.x,
  z: SKULL_COVE.z - x * coveFront.x + z * coveFront.z,
})

/** A map point in the cove's own frame. */
export const coveLocal = (x, z) => {
  const dx = x - SKULL_COVE.x
  const dz = z - SKULL_COVE.z
  return { x: dx * coveFront.z - dz * coveFront.x, z: dx * coveFront.x + dz * coveFront.z }
}

/**
 * Its land, as round lobes in its frame: the main body with the beach and the tavern, the skull
 * rock's footing, the cliff the tent stands on, the treasure islet across the rope bridge and the
 * headland the cannon fort holds.
 */
const COVE_LOBES = [
  { x: 3, z: -3, r: 11, seed: 1 },
  { x: -4, z: -9, r: 7.5, seed: 2 },
  { x: 11, z: -9, r: 8, seed: 3 },
  { x: -19, z: -1, r: 5.5, seed: 4 },
  { x: 13, z: 2.5, r: 4.8, seed: 5 },
]
/** The cliff top the tent and spyglass stand on, in the cove's frame, and how high it rises. */
export const COVE_CLIFF = { x: 11, z: -10, rise: 3.6, flat: 3.6, foot: 7 }
/** The flat sandy top of the cove's beaches. */
const COVE_SAND = 0.68

/** How far inland of the cove's shore a point in its frame is (negative out at sea). */
const coveInland = (x, z) => {
  let inland = -Infinity
  for (const lobe of COVE_LOBES) {
    const angle = Math.atan2(z - lobe.z, x - lobe.x)
    const shore = lobe.r + 0.7 * Math.sin(3 * angle + lobe.seed * 1.9) + 0.4 * Math.sin(5 * angle + lobe.seed)
    inland = Math.max(inland, shore - Math.hypot(x - lobe.x, z - lobe.z))
  }
  return inland
}

/** The cove's land or sea floor at a point in its frame. */
const coveHeight = (x, z) => {
  const inland = coveInland(x, z)
  if (inland < 0) return Math.max(-6, inland * 0.36)
  const sand = Math.min(1, inland / 2.4) * COVE_SAND
  const cliff = COVE_CLIFF.rise * (1 - smooth(COVE_CLIFF.flat, COVE_CLIFF.foot, Math.hypot(x - COVE_CLIFF.x, z - COVE_CLIFF.z)))
  return sand + cliff * smooth(0, 2.5, inland)
}

/** The decks of the cove: its dock out into the bay, the rope bridge to the treasure islet and the stilt hut's walk and porch. */
const coveDeck = (from, to, width, deck, sag = 0) => ({ start: coveAt(from[0], from[1]), end: coveAt(to[0], to[1]), width, deck, arch: -sag, cove: true })
export const COVE_DOCK = coveDeck([1, 6], [1, 17.5], 2.6, 1.05)
export const COVE_ROPE_BRIDGE = coveDeck([-15, -1.8], [-6.6, -1.8], 1.6, 1.05, 0.35)
export const COVE_HUT_WALK = coveDeck([-3.6, 5.2], [-6.9, 5.9], 1.4, 1.1)
export const COVE_HUT_PORCH = coveDeck([-6.8, 6], [-9.8, 6], 3.2, 1.1)
export const COVE_DECKS = [COVE_DOCK, COVE_ROPE_BRIDGE, COVE_HUT_WALK, COVE_HUT_PORCH]

/** Where the pirates' sloop lies moored, alongside the dock, bow out to sea, in the cove's frame. */
export const COVE_SLOOP = { x: -3.7, z: 12.2 }
/** Where boats can't go: the sloop's hull, as circles on the water. */
export const MOORED = [-4, -1.3, 1.3, 4].map((along) => ({ ...coveAt(COVE_SLOOP.x, COVE_SLOOP.z + along), r: 2 }))

/**
 * The cove's set pieces, in its frame (each `{ x, z }`, with `facing` turned in the frame where it
 * matters): the skull rock, the tavern, the pirates' table, the cannon fort, the tent and its
 * spyglass up the cliff, the stairs up to them, the stilt huts, the treasure chest and the parrot.
 */
export const COVE = {
  skull: { x: -4, z: -9.5 },
  tavern: { x: 7, z: 0.5 },
  table: { x: 2.9, z: 3.4 },
  fort: { x: 13.2, z: 3.2 },
  tent: { x: 12.2, z: -11.4 },
  spyglass: { x: 9, z: -8.6 },
  stairs: [{ x: 9.4, z: -0.4 }, { x: 10.4, z: -5.4 }],
  hut: { x: -8.4, z: 6 },
  islandHut: { x: -21.4, z: -5.2 },
  chest: { x: -20.6, z: 1.8 },
  parrot: { x: -15.3, z: -3.1 },
}

/** The cove's solid things, as SOLIDS circles in its frame. */
const COVE_SOLIDS = [
  [COVE.skull.x, COVE.skull.z, 5.4],
  [COVE.skull.x - 3.6, COVE.skull.z + 2.4, 2],
  [COVE.skull.x + 3.6, COVE.skull.z + 2.4, 2],
  [COVE.tavern.x - 1.4, COVE.tavern.z - 0.4, 2.3],
  [COVE.tavern.x + 1.4, COVE.tavern.z - 0.4, 2.3],
  [COVE.table.x, COVE.table.z, 1.25],
  [COVE.tent.x, COVE.tent.z, 1.9],
  [COVE.spyglass.x, COVE.spyglass.z, 0.45],
  [COVE.hut.x - 0.4, COVE.hut.z, 1.3],
  [COVE.islandHut.x, COVE.islandHut.z, 1.6],
  [COVE.chest.x, COVE.chest.z, 0.75],
  [COVE.parrot.x, COVE.parrot.z, 0.2],
  // The fort's two cannons and its low wall round them
  [COVE.fort.x - 1.2, COVE.fort.z + 0.6, 0.9],
  [COVE.fort.x + 1, COVE.fort.z - 0.9, 0.9],
  ...[-0.9, -0.3, 0.3, 0.9, 1.5].map((a) => [COVE.fort.x + Math.sin(a) * 3.2 - 0.6, COVE.fort.z + Math.cos(a) * 3.2 - 0.6, 0.55]),
].map(([x, z, r]) => ({ ...coveAt(x, z), r }))

export const SEA_LEVEL = 0
// The rendered sea floats slightly above the shoreline. Walking still uses SEA_LEVEL.
export const SEA_SURFACE = SEA_LEVEL + 0.02
/** Walkers may wade where the sea floor is no deeper than this. */
const WADE_DEPTH = -0.75
/** Where the walkable world ends (the open sea beyond is drawn, not reachable): past the pirates' island, so boats can row round it. */
export const WORLD_RADIUS = 295

// A declaration, so the decks laid out above (CROSSINGS) can already use it
function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * How far inland a point is from the main island's shore (negative out at sea), in metres.
 * Exported so colours can follow the beach band.
 */
export const mainInland = (x, z) => MAIN_RADIUS(Math.atan2(z, x)) - Math.hypot(x, z)

/** Height of land (or sea floor) for distance `inland` from a shore, with an inland profile. */
const profile = (inland, peak) => {
  if (inland < 0) return Math.max(-6, inland * 0.16)
  // The beach: a gentle slope up to the dunes
  const beach = Math.min(inland, 9) * 0.07
  return beach + peak * smooth(8, 30, inland)
}

/** Rolling hills inland on the main island, highest a little north of the middle. */
const hills = (x, z) => 4.2 * Math.exp(-((x + 6) ** 2 + (z + 14) ** 2) / 900) + 0.8 * Math.sin(x * 0.09 + 1.3) * Math.cos(z * 0.08 - 0.7) + 0.4 * Math.sin(x * 0.21 + z * 0.17)

/** The volcano's crater axis, a little north of the island's middle. */
export const VOLCANO = { x: -7, z: -14 }

/** Distance from the crater axis in units of the local foothill radius. */
export function volcanoRadius(x, z) {
  const dx = x - VOLCANO.x
  const dz = z - VOLCANO.z
  if (Math.abs(dx) > 30 || Math.abs(dz) > 30) return 1
  const angle = Math.atan2(dz, dx)
  const ridge = 1 + 0.075 * Math.cos(angle * 7) + 0.045 * Math.sin(angle * 11)
  return Math.min(1, Math.hypot(dx, dz * 1.08) / (25 * ridge))
}

/** How high the volcano stands over the island round it, at its crater rim. */
const VOLCANO_HEIGHT = 20

function volcanoRise(x, z) {
  const radius = volcanoRadius(x, z)
  if (radius >= 1) return 0
  if (radius < 0.26) return VOLCANO_HEIGHT * (0.5 + 0.5 * smooth(0.1, 0.26, radius))
  return VOLCANO_HEIGHT * (1 - smooth(0.26, 1, radius)) ** 1.5
}

/** How high a mini island's flat lawn stands. */
export const MINI_TOP = 1.25
/** How high a mini island's beach rises before the lawn's bank, and how far either side of the lawn's edge the bank climbs. */
const BEACH_TOP = 0.55
const BANK = 0.75

/**
 * A mini island's height, for distance `inland` from its shore and `turf` from its lawn's edge: a
 * beach rising gently from the water, a short bank up to the flat lawn. Out at sea, a shelf of
 * clear shallows rings it before the sea floor drops away.
 */
const miniProfile = (inland, turf) => {
  if (inland < 0) return Math.max(-6, -Math.min(0.55, -inland * 0.2) + Math.min(0, inland + 2.75) * 0.45)
  return Math.min(BEACH_TOP, inland * 0.26) + (MINI_TOP - BEACH_TOP) * smooth(-BANK, BANK, turf)
}

/** The club's island's height for distance `inland` from its shore: a sand rim, then a flat grass top (the shape the mini islands once had). */
const clubProfile = (inland) => {
  if (inland < 0) return Math.max(-6, inland * 0.22)
  if (inland < 2.2) return (inland / 2.2) * 0.7
  return 0.7 + (MINI_TOP - 0.7) * smooth(2.2, 3.4, inland)
}

/**
 * The terrace the waterfall's pool sits on: the volcano's foot cut level for `FALLS_TERRACE` metres
 * round the pool's middle, easing back into the slope over `FALLS_TERRACE_EASE` beyond. The cliff
 * stands at the terrace's back edge, so the cut is hidden behind it.
 */
const FALLS_SCALE = 1.25
const FALLS_TERRACE = 4.25 * FALLS_SCALE
const FALLS_TERRACE_EASE = 5
let fallsLevel = null

/** How deep the creek's bed is cut below its banks, at its middle. */
export const CREEK_DEPTH = 0.45

/** How far the creek's bed is cut down at (x, z): full depth across its middle, easing up its banks. */
export function creekCut(x, z) {
  // Cheap reject: the creek runs east from the waterfall's pool to the beach
  if (x < 2 || x > 78 || z < 8 || z > 32) return 0
  const half = STREAM_WIDTH / 2
  return CREEK_DEPTH * (1 - smooth(half - 0.5, half + 0.9, streamDistance(x, z)))
}

/** The land under (x, z) before the creek's bed was cut: its banks, where the water's surface is drawn from. */
export function bankHeightAt(x, z) {
  const height = naturalHeight(x, z)
  const from = Math.hypot(x - FALLS.x, z - FALLS.z)
  if (from >= FALLS_TERRACE + FALLS_TERRACE_EASE) return height
  fallsLevel ??= naturalHeight(FALLS.x, FALLS.z)
  const cut = 1 - smooth(FALLS_TERRACE, FALLS_TERRACE + FALLS_TERRACE_EASE, from)
  return height + (fallsLevel - height) * cut
}

/** The land or sea floor under (x, z). */
export function heightAt(x, z) {
  return bankHeightAt(x, z) - creekCut(x, z)
}

/** The land or sea floor under (x, z), before the waterfall's terrace was cut. */
function naturalHeight(x, z) {
  const inland = mainInland(x, z)
  let height = profile(inland, 1.4 + Math.max(0, hills(x, z))) + volcanoRise(x, z)
  // The club's island: a sand rim up to a flat grass top
  const clubDx = x - CLUB_ISLAND.x
  const clubDz = z - CLUB_ISLAND.z
  if (Math.abs(clubDx) < 45 && Math.abs(clubDz) < 45) height = Math.max(height, clubProfile(clubIslandShore(Math.atan2(clubDz, clubDx)) - Math.hypot(clubDx, clubDz)))
  for (const islet of ISLETS) {
    const d = islet.radius + 1.6 * Math.sin(Math.atan2(z - islet.z, x - islet.x) * 4 + islet.x) - Math.hypot(x - islet.x, z - islet.z)
    height = Math.max(height, profile(d * 1.3, islet.peak))
  }
  // The pirates' island, far out on its own
  if (Math.abs(x - SKULL_COVE.x) < 40 && Math.abs(z - SKULL_COVE.z) < 40) {
    const local = coveLocal(x, z)
    height = Math.max(height, coveHeight(local.x, local.z))
  }
  for (const mini of MINIS) {
    const dx = x - mini.x
    const dz = z - mini.z
    if (Math.abs(dx) > MINI_REACH || Math.abs(dz) > MINI_REACH) continue
    const r = Math.hypot(dx, dz)
    const angle = Math.atan2(dz, dx)
    const inland = miniShore(mini, angle) - r
    height = Math.max(height, miniProfile(inland, inland < 0 ? -Infinity : turfEdge(mini, angle) - r))
  }
  return height
}

/** Distance from point p to segment a-b, and how far along it (0..1). */
export const alongSegment = (px, pz, a, b) => {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / (dx * dx + dz * dz)))
  return { distance: Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t)), t }
}

/**
 * The deck height under (x, z) if it's on a bridge, the landing where two bridges cross, the pier
 * or one of Skull Cove's decks, else null. `decks` asks of the decks as they stood at another time (a dig period laid back then:
 * LEGACY_DECKS, CLUB_ERA_DECKS).
 */
export function deckAt(x, z, { decks = DECKS } = {}) {
  // A landing where two bridges cross, while both of them stand
  for (const crossing of CROSSINGS) {
    if (Math.hypot(x - crossing.x, z - crossing.z) < crossing.r && crossing.decks.every((deck) => decks.includes(deck))) return crossing.y
  }
  for (const deck of decks) {
    const { distance, t } = alongSegment(x, z, deck.start, deck.end)
    if (distance < deck.width / 2) return deckHeight(deck, t)
  }
  // Upgraded islands' docks and sandbars, only on today's decks (dig spots of past periods never knew them)
  if (decks === DECKS) {
    for (const dock of openDocks) {
      const { distance, t } = alongSegment(x, z, dock.start, dock.end)
      if (distance < dock.width / 2) return deckHeight(dock, t)
    }
    for (const bar of openSandbars) {
      if (Math.hypot(x - bar.x, z - bar.z) < bar.radius) return bar.top
    }
  }
  return null
}

// --- Island levels: where each mini island's perks stand (config/islandLevels.js) ---

/** The docks of islands at the level that builds one, walkable while they're here. */
const openDocks = []

/**
 * Opens the docks of the islands given (their ids) and closes the rest: called with the world's
 * islands at the dock's level whenever they load. The browser's alone; the server never opens one.
 */
export function setOpenDocks(plotIds) {
  const wanted = [...new Set(plotIds)].map((id) => plotPerks(id)?.dock).filter(Boolean)
  openDocks.splice(0, openDocks.length, ...wanted)
}

/** The sandbars of islands at the treasure level, walkable while they're here. */
const openSandbars = []

/**
 * Opens the sandbars of the islands given (their ids) and closes the rest, as setOpenDocks does for
 * docks. The browser's alone; the server never opens one.
 */
export function setOpenSandbars(plotIds) {
  const wanted = [...new Set(plotIds)].flatMap((id) => plotPerks(id)?.sandbars ?? [])
  openSandbars.splice(0, openSandbars.length, ...wanted)
}

/** The open dock under (x, z) and how far along it (0 at the beach, 1 at its end), or null. */
export function dockAt(x, z) {
  for (const dock of openDocks) {
    const { distance, t } = alongSegment(x, z, dock.start, dock.end)
    if (distance < dock.width / 2 + 0.3) return { dock, t }
  }
  return null
}

const DOCK = { length: 9, width: 2.2, deck: 0.62, inland: 2.2 }
/** A treasure sandbar: how wide, how high its flat top stands over the sea, how far out past the shore its middle sits. */
const SANDBAR = { radius: 2.6, top: 0.16, out: 5.6 }
const GEM_SLOTS = 14
const PERKS = new Map()

/** A fixed 0..1 for a number, the same everywhere: where gems lie and how they turn. */
const jitter = (n) => {
  const s = Math.sin(n * 12.9898) * 43758.5453
  return s - Math.floor(s)
}

/**
 * Where an island's perks stand, in world metres: `fireflies` over its grass (a middle and a reach), `flag` on
 * its beach off to one side of its sign, and `dock` from its beach straight out to sea (a deck like
 * the pier's), on a side clear of its bridges, its sign and the other islands; `tv` where a TV
 * stands on its beach if its owner buys one, and the way its screen faces; `gems` glinting on its
 * beach and `sandbars` out at sea, for the treasure level. Worked out once per island, the same for everyone.
 * @returns {{ fireflies: { x: number, z: number, radius: number }, flag: { x: number, z: number }, dock: object|null, sign: number, tv: { x: number, z: number, facing: number }, gems: Array<{ x: number, z: number, turn: number, size: number }>, sandbars: Array<{ x: number, z: number, radius: number, top: number, angle: number, kind: number }> }|null}
 */
export function plotPerks(plotId) {
  const mini = MINIS.find((entry) => entry.id === Number(plotId))
  if (!mini) return null
  if (PERKS.has(mini.id)) return PERKS.get(mini.id)
  const at = (angle, r) => ({ x: mini.x + Math.cos(angle) * r, z: mini.z + Math.sin(angle) * r })
  // The sign's bearing from the middle (Plots.jsx stands it SIGN_RADIUS out, turned by SIGN_TURN)
  const facing = Math.atan2(-mini.x, -mini.z) + 0.6
  const sign = Math.atan2(Math.cos(facing), Math.sin(facing))
  const landings = landingsOf(mini)
  const clear = (angle, gap) => landings.every((landing) => angleGap(angle, landing) > gap)

  // The dock: the broad beach first, then bearings either side of it
  let dock = null
  const fan = fanOf(mini).angle
  for (let k = 0; k < 25 && !dock; k++) {
    const angle = fan + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.26
    if (!clear(angle, 0.75) || angleGap(angle, sign) < 0.55) continue
    const shore = miniShore(mini, angle)
    const start = at(angle, shore - DOCK.inland)
    const end = at(angle, shore + DOCK.length - DOCK.inland)
    // Out over open water, clear of every bridge and deck, and of the other islands
    let open = true
    for (let i = 1; i <= 6 && open; i++) {
      const p = at(angle, shore + i * ((DOCK.length - DOCK.inland) / 6) + 0.5)
      if (heightAt(p.x, p.z) > -0.15) open = false
      if (DECKS.some((deck) => alongSegment(p.x, p.z, deck.start, deck.end).distance < deck.width / 2 + 2.5)) open = false
    }
    if (open && MINIS.every((other) => other.id === mini.id || Math.hypot(other.x - end.x, other.z - end.z) > MINI_RADIUS + 4)) {
      dock = { start, end, width: DOCK.width, deck: DOCK.deck, angle }
    }
  }

  // Fireflies: a swarm over the island's grass, within its sand
  const fireflies = { x: mini.x, z: mini.z, radius: Math.max(2, coreShore(mini, sign) - 1.6) }

  // The flag: on the beach a little round from the sign, whichever side is clear
  const flagAngle = [sign - 0.5, sign + 0.5, sign - 0.9, sign + 0.9].find((angle) => clear(angle, 0.45) && (!dock || angleGap(angle, dock.angle) > 0.4)) ?? sign - 0.5
  const flag = at(flagAngle, coreShore(mini, flagAngle) - 1.4)

  // The TV (if its owner buys one): on the beach the other side of the sign from the flag, clear of
  // the bridges and the dock, its screen turned in over the island. Picked last, so nothing else moves
  const tvAngle =
    [0.55, -0.55, 0.95, -0.95, 1.35, -1.35, 1.75, -1.75]
      .map((step) => sign + step)
      .find((angle) => clear(angle, 0.45) && angleGap(angle, flagAngle) > 0.4 && (!dock || angleGap(angle, dock.angle) > 0.45)) ?? sign + 0.55
  const tvAt = at(tvAngle, coreShore(mini, tvAngle) - 1.8)
  const tv = { ...tvAt, facing: Math.atan2(mini.x - tvAt.x, mini.z - tvAt.z) }

  // The treasure level. Gems on the beach between the lawn and the water, off the bearings the
  // bridges, the sign, the flag, the TV and the dock stand on
  const taken = [sign, flagAngle, tvAngle, ...(dock ? [dock.angle] : [])]
  const gems = []
  for (let k = 0; k < GEM_SLOTS; k++) {
    const angle = (k / GEM_SLOTS) * Math.PI * 2 + (jitter(mini.id * 31 + k) - 0.5) * 0.3
    if (!clear(angle, 0.32) || taken.some((other) => angleGap(angle, other) < 0.24)) continue
    const inner = turfEdge(mini, angle) + 0.6
    const outer = miniShore(mini, angle) - 0.55
    if (outer - inner < 0.3) continue
    const spot = at(angle, inner + (outer - inner) * jitter(mini.id * 17 + k * 3))
    gems.push({ ...spot, turn: jitter(mini.id + k * 7) * Math.PI * 2, size: 1.3 + jitter(mini.id * 5 + k) * 0.7 })
  }

  // Two sandbars out at sea, the first across the island from its sign: over open water, clear of
  // every deck, the dock, the other islands and each other
  const sandbars = []
  const seaClear = (middle, radius) => {
    if (Math.hypot(middle.x, middle.z) > WORLD_RADIUS - 12 || heightAt(middle.x, middle.z) > -0.3) return false
    for (let i = 0; i < 8; i++) {
      const around = (i / 8) * Math.PI * 2
      if (heightAt(middle.x + Math.cos(around) * (radius + 1.2), middle.z + Math.sin(around) * (radius + 1.2)) > -0.2) return false
    }
    if (DECKS.some((deck) => alongSegment(middle.x, middle.z, deck.start, deck.end).distance < deck.width / 2 + radius + 2.5)) return false
    if (dock && alongSegment(middle.x, middle.z, dock.start, dock.end).distance < dock.width / 2 + radius + 2) return false
    if (MINIS.some((other) => other.id !== mini.id && Math.hypot(other.x - middle.x, other.z - middle.z) < MINI_RADIUS + radius + 5)) return false
    return sandbars.every((bar) => Math.hypot(bar.x - middle.x, bar.z - middle.z) > bar.radius + radius + 4)
  }
  // Keep the original sweep first so existing sandbars stay put. In a crowded
  // bay try the gaps between bearings, allowing a view past the sign or flag.
  for (let k = 0; k < 104 && sandbars.length < 2; k++) {
    const pass = k % 52
    const fallback = k >= 52
    const angle = sign + Math.PI + (pass % 2 ? 1 : -1) * Math.ceil(pass / 2) * 0.12 + (fallback ? 0.06 : 0)
    if (!clear(angle, 0.5) || (!fallback && taken.some((other) => angleGap(angle, other) < 0.45))) continue
    // The roomiest fit first: a full bar a little way out, then nearer or further, then a smaller one
    for (const [out, radius] of [[SANDBAR.out, SANDBAR.radius], [SANDBAR.out - 1.2, SANDBAR.radius], [SANDBAR.out + 1.8, SANDBAR.radius], [SANDBAR.out - 1.4, SANDBAR.radius - 0.6]]) {
      const middle = at(angle, miniShore(mini, angle) + out)
      if (!seaClear(middle, radius)) continue
      sandbars.push({ ...middle, radius, top: SANDBAR.top, angle, kind: sandbars.length })
      break
    }
  }

  const perks = { fireflies, flag, dock, sign, tv, gems, sandbars }
  PERKS.set(mini.id, perks)
  return perks
}

/** The decks before the club came: the bridges out to the plots and the rock, the pier, Skull Cove's. */
export const LEGACY_DECKS = [...BRIDGES, PIER, ...COVE_DECKS]
/** The decks while the plots' bridges were down: the pier, Skull Cove's and the club's bridge. */
export const CLUB_ERA_DECKS = [PIER, ...COVE_DECKS, CLUB_BRIDGE]
/** Every deck you can walk on now: the bridges out to the plots and the rock, the pier, Skull Cove's, and the bridge out to the club. */
export const DECKS = [...BRIDGES, PIER, ...COVE_DECKS, CLUB_BRIDGE]

/** Where a walker stands at (x, z): a deck, the land, shallow water, or undefined (too deep). */
export function groundAt(x, z, { decks = DECKS } = {}) {
  if (Math.hypot(x, z) > WORLD_RADIUS) return undefined
  const deck = deckAt(x, z, { decks })
  const land = heightAt(x, z)
  if (deck !== null) return Math.max(deck, land)
  const floor = clubFloorAt(x, z)
  if (floor !== null) return Math.max(floor, land)
  if (land < WADE_DEPTH) return undefined
  return Math.max(land, land < 0 ? land : 0)
}

/**
 * Where a swimmer's feet hang: low enough that, lying flat and kicking, their head and shoulders
 * break the surface. Presence sends this height too, so anyone this low is drawn swimming.
 */
export const SWIM_Y = -1.2

/**
 * Where a visitor is at (x, z): standing where `groundAt` gives footing, swimming in deeper water,
 * or undefined past the edge of the world. `{ y, swim }`.
 */
export function footingAt(x, z) {
  const ground = groundAt(x, z)
  if (ground !== undefined) return { y: ground, swim: false }
  if (Math.hypot(x, z) > WORLD_RADIUS) return undefined
  return { y: SWIM_Y, swim: true }
}

// Where visitors arrive: on the beach a little way from the pier, looking along the shore with the
// sea on their left and the island on their right. Facing is a bearing: (sin f, cos f) is ahead.
const SPAWN_ANGLE = PIER_ANGLE - 0.2
const SPAWN_INLAND = 4.5
export const SPAWN = {
  x: Math.cos(SPAWN_ANGLE) * (MAIN_RADIUS(SPAWN_ANGLE) - SPAWN_INLAND),
  z: Math.sin(SPAWN_ANGLE) * (MAIN_RADIUS(SPAWN_ANGLE) - SPAWN_INLAND),
  // Along the shore (its tangent, (-sin a, cos a)) and partly inland ((-cos a, -sin a))
  facing: Math.atan2(-Math.sin(SPAWN_ANGLE) - 0.6 * Math.cos(SPAWN_ANGLE), Math.cos(SPAWN_ANGLE) - 0.6 * Math.sin(SPAWN_ANGLE)),
}

// The trader's stall (the treasure trading post): on the beach just the other side of the pier from
// where visitors arrive, its counter facing the sea
const TRADER_ANGLE = PIER_ANGLE + 0.13
const TRADER_INLAND = 7
export const TRADER = {
  x: Math.cos(TRADER_ANGLE) * (MAIN_RADIUS(TRADER_ANGLE) - TRADER_INLAND),
  z: Math.sin(TRADER_ANGLE) * (MAIN_RADIUS(TRADER_ANGLE) - TRADER_INLAND),
  facing: Math.atan2(Math.cos(TRADER_ANGLE), Math.sin(TRADER_ANGLE)),
}

// The real estate office, where islands are bought and sold between players: up the beach from where
// visitors arrive, past the price boards and clear of the banana grove, on a patch no seeded prop
// stands on (so placing it moved nothing), its counter facing the arrival point
const OFFICE_ANGLE = PIER_ANGLE - 0.55
const OFFICE_INLAND = 13
const officeX = Math.cos(OFFICE_ANGLE) * (MAIN_RADIUS(OFFICE_ANGLE) - OFFICE_INLAND)
const officeZ = Math.sin(OFFICE_ANGLE) * (MAIN_RADIUS(OFFICE_ANGLE) - OFFICE_INLAND)
export const OFFICE = {
  x: officeX,
  z: officeZ,
  facing: Math.atan2(SPAWN.x - officeX, SPAWN.z - officeZ),
}

// In the meadow inland from the office, away from the pier and the spawn view.
export const WORLD_PORTAL = { x: 6, z: 36.8, facing: 0.08 }
export const PORTAL_REACH = 4.5
const portalAt = (across, ahead) => {
  const c = Math.cos(WORLD_PORTAL.facing)
  const s = Math.sin(WORLD_PORTAL.facing)
  return { x: WORLD_PORTAL.x + across * c + ahead * s, z: WORLD_PORTAL.z - across * s + ahead * c }
}
export const PORTAL_ARRIVAL = { ...portalAt(0, 4), facing: WORLD_PORTAL.facing + Math.PI }

/**
 * A spot `out` metres from the crater's axis at `bearing` (0 is due south, toward the arrival beach;
 * positive is east, on your right as you look up at the mountain from the beach), turned halfway
 * between straight out from the mountain and toward where visitors arrive, so it backs into the
 * slope and still faces the beach.
 */
const onVolcano = (bearing, out) => {
  const x = VOLCANO.x + Math.sin(bearing) * out
  const z = VOLCANO.z + Math.cos(bearing) * out
  const toSpawn = Math.atan2(SPAWN.x - x, SPAWN.z - z)
  return { x, z, facing: Math.atan2(Math.sin(bearing) + Math.sin(toSpawn), Math.cos(bearing) + Math.cos(toSpawn)) }
}

// The cliff, pool, animals and rim stones share a local frame at the volcano's east foot.
export const FALLS = { ...onVolcano(0.61, 28), scale: FALLS_SCALE }
/** Keep the established clearing for seeded props and numbered dig spots. */
export const FALLS_REACH = 13

// The pool's radius in the waterfall's own (unscaled) frame, as Waterfall draws it
const FALLS_POOL_RADIUS = 3.4
let fallsPool = null
/**
 * The waterfall pool's water level (world y): just over the highest ground under the pool, deep
 * enough for fish. Waterfall stands its water here; fishing floats its bobber on it.
 */
export function fallsPoolY() {
  if (fallsPool !== null) return fallsPool
  const ground = heightAt(FALLS.x, FALLS.z)
  let highest = -Infinity
  for (let k = 0; k < 24; k++) {
    const angle = (k / 24) * Math.PI * 2
    for (const r of [0, 1.2, FALLS_POOL_RADIUS + 0.2]) {
      const x = Math.cos(angle) * r
      const z = Math.sin(angle) * r
      const wx = FALLS.x + (x * Math.cos(FALLS.facing) + z * Math.sin(FALLS.facing)) * FALLS.scale
      const wz = FALLS.z + (-x * Math.sin(FALLS.facing) + z * Math.cos(FALLS.facing)) * FALLS.scale
      highest = Math.max(highest, (heightAt(wx, wz) - ground) / FALLS.scale)
    }
  }
  fallsPool = ground + (highest + 0.36) * FALLS.scale
  return fallsPool
}

/** The swamp beside the seal rock: its middle, its half widths (m) and its water's height. */
export const SWAMP = { x: 6, z: 72, rx: 7.5, rz: 4.5, surface: 0.035 }

/**
 * Where the waterfall stood on the meadow before it moved against the volcano. The seeded props
 * were laid out round this spot and still are, so none of them moved; the few standing where the
 * waterfall and the cave are now are cleared afterwards (islandProps).
 */
const PROPS_FALLS_GAP = { x: -24, z: 19.5, reach: 6.5 }

/** A point given in the waterfall's own frame (+z toward where visitors arrive, in its unscaled metres), on the island. */
export const fallsFrame = (x, z) => ({
  x: FALLS.x + (x * Math.cos(FALLS.facing) + z * Math.sin(FALLS.facing)) * FALLS.scale,
  z: FALLS.z + (-x * Math.sin(FALLS.facing) + z * Math.cos(FALLS.facing)) * FALLS.scale,
})

// The cave in the volcano's west slope (on the left, seen from the beach), sealed with a golden
// cover, part way up the mountain where the path from the beach ends. Nobody can open it yet
export const CAVE = onVolcano(-0.61, 19)
/** How far round its mouth the cave and its rocks reach. */
export const CAVE_REACH = 4.5

// --- Trails: the dirt path and the waterfall's stream ---

/** A point `ahead` metres in front of the cave's mouth, or of the waterfall's pool's middle. */
const caveAhead = (ahead) => ({ x: CAVE.x + Math.sin(CAVE.facing) * ahead, z: CAVE.z + Math.cos(CAVE.facing) * ahead })
const fallsFront = (ahead) => ({ x: FALLS.x + Math.sin(FALLS.facing) * ahead, z: FALLS.z + Math.cos(FALLS.facing) * ahead })

/** Points smoothed into a dense line (uniform Catmull-Rom), about `step` metres apart. */
const smoothLine = (points, step = 0.8) => {
  const line = []
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)]
    const p1 = points[i]
    const p2 = points[i + 1]
    const p3 = points[Math.min(points.length - 1, i + 2)]
    const count = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.z - p1.z) / step))
    for (let k = 0; k < count; k++) {
      const t = k / count
      const t2 = t * t
      const t3 = t2 * t
      const at = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3)
      line.push({ x: at(p0.x, p1.x, p2.x, p3.x), z: at(p0.z, p1.z, p2.z, p3.z) })
    }
  }
  line.push(points[points.length - 1])
  return line
}

/**
 * The dirt paths, each a dense line: from the beach (beside the Christmas tree's spot)
 * winding up to the cave, a branch across to the waterfall's pool, and switchbacks from the cave up
 * the mountain to the crater's rim.
 */
export const PATHS = [
  smoothLine([{ x: -9.5, z: 50.5 }, { x: -10.5, z: 40 }, { x: -13.5, z: 30 }, { x: -16, z: 21 }, { x: -18, z: 13 }, caveAhead(3)]),
  smoothLine([{ x: -13.5, z: 30 }, { x: -5, z: 26.5 }, { x: 3, z: 25 }, fallsFront(11.5)]),
  smoothLine([caveAhead(3), { x: -12.5, z: 3.5 }, { x: -17, z: -2.5 }, { x: -11.5, z: -5 }, { x: -14.5, z: -10.5 }]),
]
/** How wide the dirt paths are. */
export const PATH_WIDTH = 2.2

/** The stream the waterfall's pool spills into, running east down to the beach. */
export const STREAM = (() => {
  const bend = fallsFront(7)
  const course = smoothLine([bend, { x: 24, z: 18 }, { x: 36, z: 17 }, { x: 48, z: 19 }, { x: 60, z: 21 }, { x: 70, z: 23 }])
  // Round the bend out of the smaller pool so the inside bank doesn't fold
  // over itself. Rejoin the original channel downstream of the turn.
  const from = fallsFront(3.5 * FALLS.scale)
  const to = course[5]
  const turn = Array.from({ length: 8 }, (_, i) => {
    const t = i / 8
    const at = (a, b, c) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c
    return { x: at(from.x, bend.x, to.x), z: at(from.z, bend.z, to.z) }
  })
  return [...turn, ...course.slice(5)]
})()
/** How wide the stream is. */
export const STREAM_WIDTH = 2.4

// Only the upstream section needs its own water. Fade the last few metres
// within the flooded bed, ending above the sea's depth buffer.
export const CREEK_OUTLET = SEA_SURFACE + 0.035
export const CREEK_FADE_START = CREEK_OUTLET + 0.16

export function creekSurface() {
  const rows = []
  const half = STREAM_WIDTH / 2 + 0.55
  let along = 0
  for (let i = 0; i < STREAM.length; i++) {
    const { x, z } = STREAM[i]
    const next = STREAM[Math.min(i + 1, STREAM.length - 1)]
    const back = STREAM[Math.max(i - 1, 0)]
    const dx = next.x - back.x
    const dz = next.z - back.z
    const length = Math.hypot(dx, dz) || 1
    const sideX = -dz * half / length
    const sideZ = dx * half / length
    along += Math.hypot(x - back.x, z - back.z)
    const bank = Math.min(bankHeightAt(x, z), bankHeightAt(x + sideX * 0.6, z + sideZ * 0.6), bankHeightAt(x - sideX * 0.6, z - sideZ * 0.6))
    const y = Math.max(CREEK_OUTLET, bank - 0.12)
    rows.push({ x, y, z, sideX, sideZ, along })
    if (y === CREEK_OUTLET) break
  }
  return rows
}

/** Distance from (x, z) to the nearest point of a dense line. */
const toLine = (x, z, line) => {
  let best = Infinity
  for (let i = 0; i < line.length - 1; i++) best = Math.min(best, alongSegment(x, z, line[i], line[i + 1]).distance)
  return best
}

/** Distance from (x, z) to the nearest dirt path's middle. */
export const pathDistance = (x, z) => Math.min(...PATHS.map((line) => toLine(x, z, line)))

/** Distance from (x, z) to the stream's middle. */
export const streamDistance = (x, z) => toLine(x, z, STREAM)

/** Whether (x, z) is on a path or in the stream, with `pad` metres to spare. */
export const onTrail = (x, z, pad = 0) => pathDistance(x, z) < PATH_WIDTH / 2 + pad || streamDistance(x, z) < STREAM_WIDTH / 2 + pad

// The Book of Hup (HupLore): on a stone lectern on the grass at the pool's front left, turned to
// whoever walks up from the arrival beach. Inside the waterfall's clearing, so no prop moved
const LORE_AT = fallsFrame(-3.8, 3.5)
export const LORE = { ...LORE_AT, facing: FALLS.facing - 0.45 }
// Its notice board, telling of the treasure behind the door: a step to the lectern's right, toward
// the path, turned the same way
const LORE_SIGN_AT = fallsFrame(-2.3, 4.7)
export const LORE_SIGN = { ...LORE_SIGN_AT, facing: FALLS.facing - 0.25 }

// Fabian Vogelsteller's statue: him, painted and half again life size, on a low round base on the
// grass just up from where visitors arrive, waving at them. No seeded prop stands
// within 6 m of it, so placing it moved nothing
const STATUE_X = -6
const STATUE_Z = 37
export const STATUE = {
  x: STATUE_X,
  z: STATUE_Z,
  facing: Math.atan2(SPAWN.x - STATUE_X, SPAWN.z - STATUE_Z),
}

// The ad billboard (AdBoard): on the arrival beach a few steps up from the market board, turned to
// face where visitors arrive. Clear of every seeded prop by two metres
const AD_BOARD_X = 6.8
const AD_BOARD_Z = 49.2
export const AD_BOARD = {
  x: AD_BOARD_X,
  z: AD_BOARD_Z,
  facing: Math.atan2(SPAWN.x - AD_BOARD_X, SPAWN.z - AD_BOARD_Z),
  // How far from its middle its two log posts stand, and its tiki torches
  post: 2.7,
  torch: 3.4,
}
/** A point `across` metres along the billboard's face from its middle (+ to its right, seen from the front). */
export const adBoardAt = (across) => ({ x: AD_BOARD.x + Math.cos(AD_BOARD.facing) * across, z: AD_BOARD.z - Math.sin(AD_BOARD.facing) * across })

// The yoga class (YogaClass): three mats side by side on the beach up from the real estate office,
// facing the sea. No seeded prop stands within 6 m of it, so placing it moved nothing
export const YOGA = { x: 19.5, z: 45.5 }
/** How far from the middle of the yoga class its mats reach. */
export const YOGA_REACH = 1.9

// The pet shop (PetShop): Penny's little shop up the beach past the real estate office and the yoga
// class, its counter turned to where visitors arrive, with a pen of puppies at its side. No seeded
// prop stands within 5 m of it, so placing it moved nothing. Laid out in its own frame (petShopAt):
// +z out of its counter, +x to its right seen from there
const PET_SHOP_X = 26.5
const PET_SHOP_Z = 40.5
export const PET_SHOP = {
  x: PET_SHOP_X,
  z: PET_SHOP_Z,
  facing: Math.atan2(SPAWN.x - PET_SHOP_X, SPAWN.z - PET_SHOP_Z),
}
/** A point given in the pet shop's frame (+z out of its counter, +x its right seen from there), on the island. */
export const petShopAt = (lx, lz) => {
  const c = Math.cos(PET_SHOP.facing)
  const s = Math.sin(PET_SHOP.facing)
  return { x: PET_SHOP.x + lx * c + lz * s, z: PET_SHOP.z - lx * s + lz * c }
}
/** Where things stand at the pet shop, in its frame: the shop itself, Penny, the puppies' pen and the kennel on show. */
export const PET_SHOP_SPOTS = {
  // The shop: `width` across, `depth` back from its counter (the front, at z 0)
  shop: { x: 0, z: -1.3, width: 3.6, depth: 2.6 },
  penny: { x: 0, z: -0.75 },
  pen: { x: -3.3, z: 0.4, half: 1.15 },
  kennel: { x: 2.9, z: 0.2 },
}
/** Where a visitor stands to buy a pet (in front of the counter), and how near counts. */
export const PET_SHOP_COUNTER = petShopAt(0, 1.1)
export const PET_SHOP_REACH = 2.6
const PET_SHOP_SOLIDS = [
  ...[-1.2, 0, 1.2].map((x) => ({ ...petShopAt(x, PET_SHOP_SPOTS.shop.z), r: 1.4 })),
  { ...petShopAt(PET_SHOP_SPOTS.pen.x, PET_SHOP_SPOTS.pen.z), r: PET_SHOP_SPOTS.pen.half * 1.35 },
  { ...petShopAt(PET_SHOP_SPOTS.kennel.x, PET_SHOP_SPOTS.kennel.z), r: 0.75 },
]

// The Hup Club (HupClub): an open-air nightclub on its own island (CLUB_ISLAND), its DJ at the back
// and its open front turned to the bridge and the main island. Laid out in its own frame (clubAt):
// +z toward its open front, its middle the middle of the floor
export const CLUB = {
  x: CLUB_ISLAND.x - Math.sin(CLUB_ISLAND.facing) * CLUB_ISLAND.back,
  z: CLUB_ISLAND.z - Math.cos(CLUB_ISLAND.facing) * CLUB_ISLAND.back,
  facing: CLUB_ISLAND.facing,
}
/** The club's round wooden floor: walked on all over, `ramp` metres of sloping edge back down to the grass. */
export const CLUB_FLOOR = { r: 7.5, ramp: 1.6, lift: 0.3 }
/** A point given in the club's frame (+z its open front, +x its right seen from there), on the island. */
export const clubAt = (lx, lz) => {
  const c = Math.cos(CLUB.facing)
  const s = Math.sin(CLUB.facing)
  return { x: CLUB.x + lx * c + lz * s, z: CLUB.z - lx * s + lz * c }
}
/** Where things stand in the club, in its frame: the DJ's booth, the speakers, the four dancers' podiums, the fog machines and the gate. */
export const CLUB_SPOTS = {
  dj: { x: 0, z: -5 },
  speakers: [
    { x: -2.9, z: -5.2 },
    { x: 2.9, z: -5.2 },
  ],
  podiums: [
    { x: -5, z: -2.3 },
    { x: 5, z: -2.3 },
    { x: -4.6, z: 3.2 },
    { x: 4.6, z: 3.2 },
  ],
  truss: [
    { x: -4.6, z: -6.3 },
    { x: 4.6, z: -6.3 },
  ],
  // The gate where the bridge lands: its two posts either side of the way in, and the ticket booth
  gate: { z: 13.6, half: 1.75, booth: { x: -3.7, z: 12.9 } },
  // The fog machines, either side of the floor's back edge, blowing out across it
  steam: [
    { x: -2.3, z: -3.75 },
    { x: 2.3, z: -3.75 },
  ],
  // The bar, on the floor's left between the podiums: a counter `length` long down the club, its
  // front facing the dance floor (+x), the shelf of bottles behind it
  bar: { x: -6, z: 0.45, length: 2.4 },
}
let clubFloorY = null
/** How high the club's floor stands: a step up over the highest grass under it. */
export const clubFloorHeight = () => {
  if (clubFloorY === null) {
    let top = -Infinity
    for (let a = 0; a < 32; a++)
      for (const r of [0, CLUB_FLOOR.r / 2, CLUB_FLOOR.r]) top = Math.max(top, heightAt(CLUB.x + Math.cos((a / 32) * Math.PI * 2) * r, CLUB.z + Math.sin((a / 32) * Math.PI * 2) * r))
    clubFloorY = top + CLUB_FLOOR.lift
  }
  return clubFloorY
}
/** The club floor's walking height at (x, z), its sloping edge included, or null off it. */
function clubFloorAt(x, z) {
  const d = Math.hypot(x - CLUB.x, z - CLUB.z)
  if (d > CLUB_FLOOR.r + CLUB_FLOOR.ramp) return null
  const floor = clubFloorHeight()
  if (d <= CLUB_FLOOR.r) return floor
  return floor + (heightAt(x, z) - floor) * ((d - CLUB_FLOOR.r) / CLUB_FLOOR.ramp)
}
/** How far from its middle the club and its sloping edge reach. */
export const CLUB_REACH = CLUB_FLOOR.r + CLUB_FLOOR.ramp
const CLUB_SOLIDS = [
  ...[-0.8, 0, 0.8].map((x) => ({ ...clubAt(x, CLUB_SPOTS.dj.z), r: 0.75 })),
  ...CLUB_SPOTS.speakers.map((spot) => ({ ...clubAt(spot.x, spot.z), r: 0.7 })),
  ...CLUB_SPOTS.podiums.map((spot) => ({ ...clubAt(spot.x, spot.z), r: 0.85 })),
  ...CLUB_SPOTS.truss.map((spot) => ({ ...clubAt(spot.x, spot.z), r: 0.3 })),
  ...CLUB_SPOTS.steam.map((spot) => ({ ...clubAt(spot.x, spot.z), r: 0.4 })),
  ...[-1, 1].map((side) => ({ ...clubAt(side * CLUB_SPOTS.gate.half, CLUB_SPOTS.gate.z), r: 0.35 })),
  { ...clubAt(CLUB_SPOTS.gate.booth.x, CLUB_SPOTS.gate.booth.z), r: 1.05 },
  ...[-1, 0, 1].map((k) => ({ ...clubAt(CLUB_SPOTS.bar.x - 0.1, CLUB_SPOTS.bar.z + k * 0.85), r: 0.6 })),
]

/** Where a visitor stands to order at the club's bar (in front of the counter), and how near counts. */
export const BAR_SPOT = clubAt(CLUB_SPOTS.bar.x + 1.1, CLUB_SPOTS.bar.z)
export const BAR_REACH = 2.4

// The seals' rock (Seals): a low rock in the shallows straight out from where visitors come
// ashore, about 11 m off the beach in a metre of water, clear of the pier. `r` is how far round it
// a walker is kept
export const SEAL_ROCK = { x: -1.5, z: 64.9, r: 1.5 }

/** A point `ahead` metres out in front of the waterfall's pool (negative: behind it, toward the cliff). */
const fallsAhead = (ahead) => ({ x: FALLS.x + Math.sin(FALLS.facing) * ahead * FALLS.scale, z: FALLS.z + Math.cos(FALLS.facing) * ahead * FALLS.scale })

/**
 * What a walker can't walk through, as circles on the ground: the waterfall's pool with its rim of
 * stones, the cliff behind it, the cave's sealed mouth, the statue's base, the yoga mats, the Book of Hup and its board, and
 * the ad billboard, the seals' rock, and the boatyard's upturned boat and Sam. Walker keeps visitors out of
 * these as it keeps them out of each other; the island's own folk (the beach-goers, the regulars, pets) never step
 * into them (insideSolid).
 */
export const SOLIDS = [
  { ...fallsAhead(0), r: 4.25 * FALLS.scale },
  { ...fallsAhead(-3.9), r: 4.1 * FALLS.scale },
  // The cave's golden cover and the rocks framing its mouth
  { x: CAVE.x, z: CAVE.z, r: 2.2 },
  { x: STATUE.x, z: STATUE.z, r: 1.15 },
  // The arch and its raised stone steps.
  ...[-1.45, -0.72, 0, 0.72, 1.45].map((x) => ({ ...portalAt(x, 0.24), r: 0.86 })),
  ...[-0.8, 0, 0.8].map((x) => ({ ...portalAt(x, 1.1), r: 0.68 })),
  { x: YOGA.x, z: YOGA.z, r: YOGA_REACH },
  { x: LORE.x, z: LORE.z, r: 0.5 },
  { x: LORE_SIGN.x, z: LORE_SIGN.z, r: 0.3 },
  { x: SEAL_ROCK.x, z: SEAL_ROCK.z, r: SEAL_ROCK.r },
  // The upturned boat on its trestles, and Sam beside it
  ...[-0.8, 0, 0.8].map((k) => ({ x: BOATYARD.x + Math.sin(BOATYARD.facing) * k, z: BOATYARD.z + Math.cos(BOATYARD.facing) * k, r: 0.75 })),
  { x: BOATYARD.sam.x, z: BOATYARD.sam.z, r: 0.35 },
  // The pirates' island: the skull rock, the tavern, the fort and the rest
  ...COVE_SOLIDS,
  // The club's DJ booth, speakers, dancers' podiums, light truss, fog machines and gate
  ...CLUB_SOLIDS,
  // The pet shop, its puppies' pen and the kennel on show
  ...PET_SHOP_SOLIDS,
  // The billboard: its face down to knee height, wall to wall between its posts, and its torches
  ...[-2.4, -1.2, 0, 1.2, 2.4].map((across) => ({ ...adBoardAt(across), r: 0.45 })),
  ...[-1, 1].map((side) => ({ ...adBoardAt(side * AD_BOARD.post), r: 0.3 })),
  ...[-1, 1].map((side) => ({ ...adBoardAt(side * AD_BOARD.torch), r: 0.18 })),
]

/**
 * Solid things a season's set pieces put on the island while they stand (the Christmas tree), the
 * same circles as SOLIDS: each piece adds its own when it appears and takes it away when it goes
 * (SeasonScene). Only the page knows of them; the server plans walks without them.
 */
export const PIECE_SOLIDS = []

/** Every solid thing standing now: the island's own, then the season's. */
export const SOLID_LISTS = [SOLIDS, PIECE_SOLIDS]

/** Whether (x, z) is inside one of the solid things, or within `pad` metres of one (half a body's width). */
export const insideSolid = (x, z, pad = 0) => SOLID_LISTS.some((list) => list.some((solid) => Math.hypot(x - solid.x, z - solid.z) < solid.r + pad))

// --- Props, from a fixed seed ---

const seeded = (seed) => {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clearOfDecks = (x, z, margin) => [...BRIDGES, PIER].every((deck) => alongSegment(x, z, deck.start, deck.end).distance > deck.width / 2 + margin)

// --- Plots: each mini island is one ---

/** What people buy: one plot per mini island, standing on its flat top, numbered as the islands are. */
export const PLOTS = MINIS.map(({ id, x, z, tier }) => ({ id, x, z, y: MINI_TOP, tier }))

/** The plot standing at (x, z), or null. */
export const plotAt = (x, z) => PLOTS.find((plot) => Math.hypot(plot.x - x, plot.z - z) <= PLOT_RADIUS) || null

/** Whether a spot keeps `margin` metres clear of every plot. */
const clearOfPlots = (x, z, margin) => PLOTS.every((plot) => Math.hypot(plot.x - x, plot.z - z) > PLOT_RADIUS + margin)

/** Spots on the main island between `minInland` and `maxInland` from the shore, spaced apart. */
function scatter(random, count, { minInland, maxInland, spacing, taken = [], attempts = count * 60 }) {
  const spots = []
  for (let tries = 0; spots.length < count && tries < attempts; tries++) {
    const angle = random() * Math.PI * 2
    const inland = minInland + random() * (maxInland - minInland)
    const r = MAIN_RADIUS(angle) - inland
    const x = Math.cos(angle) * r
    const z = Math.sin(angle) * r
    if (!clearOfDecks(x, z, 2.5)) continue
    // Keep the arrival beach open, so nobody lands with a palm in their face
    if (Math.hypot(x - SPAWN.x, z - SPAWN.z) < 14) continue
    // and the trader's stall and the real estate office clear of clutter
    if (Math.hypot(x - TRADER.x, z - TRADER.z) < 7) continue
    if (Math.hypot(x - OFFICE.x, z - OFFICE.z) < 6) continue
    if (Math.hypot(x - PROPS_FALLS_GAP.x, z - PROPS_FALLS_GAP.z) < PROPS_FALLS_GAP.reach) continue
    // Plots are their owners' to fill
    if (!clearOfPlots(x, z, 1.2)) continue
    if ([...taken, ...spots].some((spot) => Math.hypot(spot.x - x, spot.z - z) < spacing)) continue
    spots.push({ x, z, y: heightAt(x, z), angle, turn: random() * Math.PI * 2, size: 0.85 + random() * 0.35 })
  }
  return spots
}

/** Whether a spot stands where the waterfall (since it moved), the cave or a trail is, with `pad` to spare. */
const inFallsOrCave = (x, z, pad) =>
  Math.hypot(x - FALLS.x, z - FALLS.z) < FALLS_REACH + pad || Math.hypot(x - CAVE.x, z - CAVE.z) < CAVE_REACH + pad || onTrail(x, z, pad)

/** Round trees scattered up the volcano's green slopes, from their own seed so nothing else moved. */
function slopeTrees(taken) {
  const random = seeded(20261214)
  const trees = []
  for (let tries = 0; trees.length < 34 && tries < 3000; tries++) {
    const angle = random() * Math.PI * 2
    const out = 13 + random() * 13
    const x = VOLCANO.x + Math.sin(angle) * out
    const z = VOLCANO.z + Math.cos(angle) * out
    const radius = volcanoRadius(x, z)
    if (radius < 0.55 || radius > 0.97) continue
    if (inFallsOrCave(x, z, 2) || !clearOfDecks(x, z, 2)) continue
    if ([...taken, ...trees].some((tree) => Math.hypot(tree.x - x, tree.z - z) < 4.6)) continue
    trees.push({ x, z, y: heightAt(x, z), angle, turn: random() * Math.PI * 2, size: 0.8 + random() * 0.35 })
  }
  return trees
}

/**
 * Rocks in the surf round the mini islands, from their own seed so nothing else moved: two to four
 * little clusters on each, half in the water at its plain shore (never out on a sandbank or its
 * broad beach, never by a bridge), and always past its buildable circle.
 */
function shoreRocks() {
  const random = seeded(20261217)
  const rocks = []
  for (const mini of MINIS) {
    const clusters = 2 + Math.floor(random() * 3)
    for (let k = 0; k < clusters; k++) {
      const angle = random() * Math.PI * 2
      const count = 1 + Math.floor(random() * 3)
      const sizes = Array.from({ length: count }, (_, n) => (n ? 0.4 + random() * 0.3 : 0.6 + random() * 0.45))
      const offsets = Array.from({ length: count }, () => [random() - 0.5, random() - 0.5])
      if (lobeReach(mini, angle) > 0.4 || fanReach(mini, angle) > 0.5) continue
      if (landingsOf(mini).some((landing) => angleGap(angle, landing) < 0.4)) continue
      sizes.forEach((size, n) => {
        const r = Math.max(coreShore(mini, angle) + 0.2, PLOT_RADIUS + size * 1.3) + offsets[n][0] * 1.4
        const turn = angle + offsets[n][1] * 0.5
        const x = mini.x + Math.cos(turn) * r
        const z = mini.z + Math.sin(turn) * r
        if (Math.hypot(x - mini.x, z - mini.z) < PLOT_RADIUS + size || !clearOfDecks(x, z, 1)) return
        rocks.push({ x, z, y: heightAt(x, z), turn: random() * Math.PI * 2, size })
      })
    }
  }
  return rocks
}

/**
 * Tufts of grass on the mini islands, from their own seed so nothing else moved: a fringe all round
 * each lawn's edge, spilling onto the beach; a few out on its lawn; and taller, sun-bleached dune
 * grass on its sandbanks and broad beach (`dune`). Those inside the buildable circle carry their
 * island's number (`plot`), so an owner's things never stand in grass (Plots); the rest always grow.
 */
function grassTufts() {
  const random = seeded(20261218)
  const tufts = []
  const add = (mini, angle, r, size, dune = false) => {
    const x = mini.x + Math.cos(angle) * r
    const z = mini.z + Math.sin(angle) * r
    if (!clearOfDecks(x, z, 0.5)) return
    tufts.push({ x, z, y: heightAt(x, z), turn: random() * Math.PI * 2, size, dune, plot: r < PLOT_RADIUS ? mini.id : null })
  }
  for (const mini of MINIS) {
    const fringe = 30
    for (let k = 0; k < fringe; k++) {
      const angle = ((k + random() * 0.7) / fringe) * Math.PI * 2
      add(mini, angle, turfEdge(mini, angle) - 0.25 + random() * 0.85, 0.75 + random() * 0.5)
    }
    for (let k = 0; k < 7; k++) {
      const angle = random() * Math.PI * 2
      add(mini, angle, 1.5 + Math.sqrt(random()) * 4.5, 0.65 + random() * 0.35)
    }
    for (const bank of [...lobesOf(mini), fanOf(mini)]) {
      for (let k = 0; k < 4; k++) {
        const angle = bank.angle + (random() - 0.5) * 0.7
        const shore = miniShore(mini, angle)
        const from = Math.max(PLOT_RADIUS + 0.4, turfEdge(mini, angle) + 0.6)
        if (shore - 1.3 <= from) continue
        add(mini, angle, from + random() * (shore - 1.3 - from), 1.3 + random() * 0.6, true)
      }
    }
  }
  return tufts
}

/**
 * The pirates' island's palms, in its frame: on the treasure islet, along the beach, up the cliff
 * and growing out of the skull rock's ledges (`lift` metres up off the land).
 */
const COVE_PALMS = [
  [-19.8, -2.6, 0.95, 0],
  [-21.8, 0.3, 0.8, 0],
  [-17.2, 1.8, 0.75, 0],
  [-5.6, 2.6, 0.85, 0],
  [10.2, 4.6, 0.8, 0],
  [15.6, -7, 0.9, 0],
  [13.8, -14.2, 0.85, 0],
  [7.4, -13, 0.8, 0],
  [-0.1, -10.2, 0.7, 8.1],
  [-7.9, -10.6, 0.65, 7.9],
]
const covePalms = () =>
  COVE_PALMS.map(([lx, lz, size, lift], k) => {
    const { x, z } = coveAt(lx, lz)
    return { x, z, y: heightAt(x, z) + lift, angle: 0, turn: k * 1.7, size }
  })

/** Palms round the club's island, in the club's frame (clubAt): either side of the floor and by the gate. */
const CLUB_PALMS = [
  [11, 3],
  [-11, 3.5],
  [10.5, -5],
  [-10.5, -4.5],
  [6, -9.8],
  [-6.2, -9.6],
  [6.8, 10.2],
  [-7.4, 9.4],
]
const clubPalms = () =>
  CLUB_PALMS.map(([lx, lz], k) => {
    const { x, z } = clubAt(lx, lz)
    return { x, z, y: heightAt(x, z), angle: 0, turn: k * 1.3, size: 0.85 + (k % 3) * 0.08 }
  })

let PROPS = null

/** Everything placed on the island, worked out once and shared. */
export function islandProps() {
  PROPS ??= layProps()
  return PROPS
}

function layProps() {
  const random = seeded(20261201)
  const huts = scatter(random, 4, { minInland: 12, maxInland: 16, spacing: 30 })
  const umbrellas = scatter(random, 16, { minInland: 2.5, maxInland: 7, spacing: 9, taken: huts })
  const palms = [
    ...scatter(random, 46, { minInland: 7, maxInland: 22, spacing: 5.5, taken: [...huts, ...umbrellas] }),
    ...ISLETS.flatMap((islet) =>
      Array.from({ length: Math.round(islet.radius / 3) }, () => {
        const angle = random() * Math.PI * 2
        const r = random() * islet.radius * 0.6
        const x = islet.x + Math.cos(angle) * r
        const z = islet.z + Math.sin(angle) * r
        return { x, z, y: heightAt(x, z), angle, turn: random() * Math.PI * 2, size: 0.8 + random() * 0.4 }
      }).filter((palm) => clearOfPlots(palm.x, palm.z, 1)),
    ),
    // The lighthouse stands in the middle of its rock
  ].filter((palm) => Math.hypot(palm.x - ISLETS[0].x, palm.z - ISLETS[0].z) > 5)
  const rocks = scatter(random, 30, { minInland: -3, maxInland: 2, spacing: 6 })
  const trees = scatter(random, 26, { minInland: 24, maxInland: 46, spacing: 7 })
  const starfish = scatter(random, 14, { minInland: -0.4, maxInland: 1.6, spacing: 5, taken: rocks })
  const balls = scatter(random, 6, { minInland: 3, maxInland: 8, spacing: 12, taken: umbrellas })
  // Sunbathers on towels along the sand, girls and boys mixed, some under their own umbrella. Drawn
  // last, so adding them moved nothing else on the island
  const sunbathers = scatter(random, 12, { minInland: 3, maxInland: 7.5, spacing: 9, taken: [...umbrellas, ...balls] }).map((spot, i) => ({
    ...spot,
    boy: random() < 0.45,
    variant: Math.floor(random() * 3),
    umbrella: random() < 0.4,
    seed: i + 1,
  }))
  // Small mushroom patches in the wooded meadows. A separate seed keeps the rest of the island's
  // established prop positions stable when these are adjusted.
  const mushrooms = scatter(seeded(20261206), 12, {
    minInland: 17,
    maxInland: 31,
    spacing: 7,
    taken: [...trees, ...palms, ...huts],
  })
  // The farmstead reaches about 6 m from its middle (barn one side, pen the other), so it needs
  // that much clear meadow round it; the woods are dense, so it gets many tries to find a gap.
  const farm = scatter(seeded(20261207), 1, {
    minInland: 13,
    maxInland: 30,
    spacing: 7,
    taken: [...trees, ...palms, ...huts, ...umbrellas, ...rocks, ...mushrooms],
    attempts: 4000,
  })[0]
  // The waterfall moved against the volcano and the cave opened in its slope after all of the above
  // was placed: whatever stood there now gives way, and nothing else moves
  const clear = (list, pad) => list.filter((prop) => !inFallsOrCave(prop.x, prop.z, pad))
  return {
    huts: clear(huts, 3),
    umbrellas: clear(umbrellas, 1),
    palms: clear(palms, 1.5),
    rocks: clear(rocks, 0.5),
    trees: [...clear(trees, 2), ...slopeTrees(clear(trees, 2))],
    starfish,
    balls: clear(balls, 0.5),
    sunbathers: clear(sunbathers, 1),
    mushrooms: clear(mushrooms, 1),
    farm: farm && !inFallsOrCave(farm.x, farm.z, 6) ? farm : null,
    shoreRocks: shoreRocks(),
    tufts: grassTufts(),
    lighthouse: { x: ISLETS[0].x, z: ISLETS[0].z, y: heightAt(ISLETS[0].x, ISLETS[0].z) },
    covePalms: covePalms(),
    clubPalms: clubPalms(),
  }
}
