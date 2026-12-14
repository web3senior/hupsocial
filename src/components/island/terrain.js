/**
 * @file components/island/terrain.js
 * @description The shape of Hup Island, as pure functions shared by what's drawn and where you can
 * walk: one main island with lobed beaches and a green hill, open to everyone, ringed by mini
 * islands people own (an inner Lagoon ring bridged to the main island and to each other, an outer
 * Reef ring bridged inward), the Lighthouse Rock and a pier out to sea. Sea level is y = 0; `heightAt` is the land (or sea floor)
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

/** The pier: straight out from the south beach. */
const PIER_ANGLE = Math.PI / 2 + 0.25

// --- Mini islands: the land people buy and decorate ---

/** A mini island's shoreline radius; its flat grass top (where things go) is PLOT_RADIUS across. */
export const MINI_RADIUS = 12
/**
 * How far from its centre a mini island can be built on, in metres: the grass top and the sand rim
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
 * The sandbanks that make each mini island its own shape: one or two spits of sand and grass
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

/** A mini island's shoreline radius at a bearing from its centre: a gentle wobble plus its sandbanks, never round. */
const miniShore = (mini, angle) => MINI_RADIUS + 0.8 * Math.sin(3 * angle + mini.id * 1.7) + 0.4 * Math.sin(5 * angle + mini.id) + lobeReach(mini, angle)

/**
 * How high a bridge's arch rises over its ends at the middle, in metres: enough for a rowboat (and
 * its rower) to pass under it over the water.
 */
export const ARCH_RISE = 1.6

/**
 * The walking height of a deck `t` of the way along it (0 to 1): flat for the pier, an arch for a
 * bridge, low at its ends and high over the water between them.
 */
export const deckHeight = (deck, t) => deck.deck + (deck.arch ?? 0) * Math.sin(Math.PI * Math.max(0, Math.min(1, t))) ** 0.7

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

/** Every bridge: main island out to the Lighthouse and each Lagoon island, round the Lagoon ring, and each Reef island inward. */
export const BRIDGES = (() => {
  const lagoon = MINIS.filter((mini) => mini.tier === 'lagoon')
  const rock = { ...ISLETS[0], angle: LIGHTHOUSE_ANGLE }
  const reach = (spot) => (spot === rock ? rock.radius - 2 : MINI_RADIUS)
  const bridges = [bridgeFromMain(rock, reach(rock)), ...lagoon.map((mini) => bridgeFromMain(mini, MINI_RADIUS))]
  // Round the ring, neighbour to neighbour (the pier's gap stays open water)
  const ring = [rock, ...lagoon].sort((a, b) => a.angle - b.angle)
  ring.forEach((here, i) => {
    const next = ring[(i + 1) % ring.length]
    if (Math.hypot(next.x - here.x, next.z - here.z) > 70) return
    bridges.push(bridgeBetween(here, reach(here), next, reach(next)))
  })
  for (const mini of MINIS.filter((entry) => entry.tier === 'reef')) {
    const distance = (anchor) => Math.hypot(anchor.x - mini.x, anchor.z - mini.z)
    const nearest = [...lagoon, rock].reduce((best, anchor) => (distance(anchor) < distance(best) ? anchor : best))
    bridges.push(bridgeBetween(nearest, reach(nearest), mini, MINI_RADIUS))
  }
  return bridges
})()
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

export const SEA_LEVEL = 0
/** Walkers may wade where the sea floor is no deeper than this. */
const WADE_DEPTH = -0.75
/** Where the walkable world ends (the open sea beyond is drawn, not reachable). */
export const WORLD_RADIUS = 175

const smooth = (a, b, x) => {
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
const VOLCANO_HEIGHT = 28

function volcanoRise(x, z) {
  const radius = volcanoRadius(x, z)
  if (radius >= 1) return 0
  if (radius < 0.26) return VOLCANO_HEIGHT * (0.5 + 0.5 * smooth(0.1, 0.26, radius))
  return VOLCANO_HEIGHT * (1 - smooth(0.26, 1, radius)) ** 1.5
}

/** How high a mini island's flat green top stands. */
export const MINI_TOP = 1.25

/** A mini island's height for distance `inland` from its shore: a sand rim, then the flat top. */
const miniProfile = (inland) => {
  if (inland < 0) return Math.max(-6, inland * 0.22)
  if (inland < 2.2) return (inland / 2.2) * 0.7
  return 0.7 + (MINI_TOP - 0.7) * smooth(2.2, 3.4, inland)
}

/**
 * The terrace the waterfall's pool sits on: the volcano's foot cut level for `FALLS_TERRACE` metres
 * round the pool's middle, easing back into the slope over `FALLS_TERRACE_EASE` beyond. The cliff
 * stands at the terrace's back edge, so the cut is hidden behind it.
 */
const FALLS_TERRACE = 8.5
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
  for (const islet of ISLETS) {
    const d = islet.radius + 1.6 * Math.sin(Math.atan2(z - islet.z, x - islet.x) * 4 + islet.x) - Math.hypot(x - islet.x, z - islet.z)
    height = Math.max(height, profile(d * 1.3, islet.peak))
  }
  for (const mini of MINIS) {
    const dx = x - mini.x
    const dz = z - mini.z
    const r = Math.hypot(dx, dz)
    if (r > MINI_RADIUS + 36) continue
    height = Math.max(height, miniProfile(miniShore(mini, Math.atan2(dz, dx)) - r))
  }
  return height
}

/** Distance from point p to segment a-b, and how far along it (0..1). */
const alongSegment = (px, pz, a, b) => {
  const dx = b.x - a.x
  const dz = b.z - a.z
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / (dx * dx + dz * dz)))
  return { distance: Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t)), t }
}

/** The deck height under (x, z) if it's on a bridge or the pier, else null. */
export function deckAt(x, z) {
  for (const deck of [...BRIDGES, PIER]) {
    const { distance, t } = alongSegment(x, z, deck.start, deck.end)
    if (distance < deck.width / 2) return deckHeight(deck, t)
  }
  return null
}

/** Where a walker stands at (x, z): a deck, the land, shallow water, or undefined (too deep). */
export function groundAt(x, z) {
  if (Math.hypot(x, z) > WORLD_RADIUS) return undefined
  const deck = deckAt(x, z)
  const land = heightAt(x, z)
  if (deck !== null) return Math.max(deck, land)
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
// visitors arrive, past the price boards and clear of Coco's kennel and the banana grove, on a patch no seeded prop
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

// The waterfall: against the volcano's east foot (on the right, seen from the beach), its cliff
// backed into the mountain's slope, pouring into a wide pool that spills down to the east beach
// (STREAM). Built `scale` times the size of the outcrop it once was on the open meadow, everything
// in its frame growing with it
export const FALLS = { ...onVolcano(0.61, 28), scale: 2 }
/** How far from the pool's middle the waterfall and its cliff reach. */
export const FALLS_REACH = 6.5 * FALLS.scale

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
 * The dirt paths, each a dense line: from the beach (between Coco's kennel and the Christmas tree's spot)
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
export const STREAM = smoothLine([fallsFront(7), { x: 24, z: 18 }, { x: 36, z: 17 }, { x: 48, z: 19 }, { x: 60, z: 21 }, { x: 70, z: 23 }])
/** How wide the stream is. */
export const STREAM_WIDTH = 2.4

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
// grass just up from where visitors arrive (behind Coco's kennel), waving at them. No seeded prop stands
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
 * these as it keeps them out of each other; the island's own folk (the beach-goers, Coco) never step
 * into them (insideSolid).
 */
export const SOLIDS = [
  { ...fallsAhead(0), r: 4.25 * FALLS.scale },
  { ...fallsAhead(-3.9), r: 4.1 * FALLS.scale },
  // The cave's golden cover and the rocks framing its mouth
  { x: CAVE.x, z: CAVE.z, r: 2.2 },
  { x: STATUE.x, z: STATUE.z, r: 1.15 },
  { x: YOGA.x, z: YOGA.z, r: YOGA_REACH },
  { x: LORE.x, z: LORE.z, r: 0.5 },
  { x: LORE_SIGN.x, z: LORE_SIGN.z, r: 0.3 },
  { x: SEAL_ROCK.x, z: SEAL_ROCK.z, r: SEAL_ROCK.r },
  // The upturned boat on its trestles, and Sam beside it
  ...[-0.8, 0, 0.8].map((k) => ({ x: BOATYARD.x + Math.sin(BOATYARD.facing) * k, z: BOATYARD.z + Math.cos(BOATYARD.facing) * k, r: 0.75 })),
  { x: BOATYARD.sam.x, z: BOATYARD.sam.z, r: 0.35 },
  // The billboard: its face down to knee height, wall to wall between its posts, and its torches
  ...[-2.4, -1.2, 0, 1.2, 2.4].map((across) => ({ ...adBoardAt(across), r: 0.45 })),
  ...[-1, 1].map((side) => ({ ...adBoardAt(side * AD_BOARD.post), r: 0.3 })),
  ...[-1, 1].map((side) => ({ ...adBoardAt(side * AD_BOARD.torch), r: 0.18 })),
]

/**
 * Solid things a season's set pieces put on the island while they stand (the Christmas tree), the
 * same circles as SOLIDS: each piece adds its own when it appears and takes it away when it goes
 * (SeasonScene). Only the page knows of them; Coco's walks are planned on the server without.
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
 * Palms on the mini islands' sandbanks, from their own seed so nothing else moved. They stand past
 * the buildable circle, so unlike the rim palms they stay once an island is sold.
 */
function sandbankPalms() {
  const random = seeded(20261213)
  return MINIS.flatMap((mini) =>
    lobesOf(mini).flatMap((lobe) => {
      const shore = miniShore(mini, lobe.angle)
      const room = shore - 1.6 - (PLOT_RADIUS + 1)
      if (room <= 0) return []
      return Array.from({ length: room > 1.5 ? 2 : 1 }, (_, k) => {
        const angle = lobe.angle + (k ? 1 : -1) * (0.05 + random() * 0.1)
        const r = PLOT_RADIUS + 1 + random() * room
        const x = mini.x + Math.cos(angle) * r
        const z = mini.z + Math.sin(angle) * r
        return { x, z, y: heightAt(x, z), angle, turn: random() * Math.PI * 2, size: 0.8 + random() * 0.35 }
      })
    }),
  ).filter((palm) => clearOfDecks(palm.x, palm.z, 1.2))
}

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
  // Two or three palms on each mini island's sand rim, clear of its bridges: drawn only while the
  // island is for sale (components/island/Plots), so they never stand in an owner's way
  const rimPalms = MINIS.flatMap((mini) =>
    Array.from({ length: 2 + Math.floor(random() * 2) }, () => {
      const angle = random() * Math.PI * 2
      const r = 8.6 + random() * 1.4
      const x = mini.x + Math.cos(angle) * r
      const z = mini.z + Math.sin(angle) * r
      return { plot: mini.id, x, z, y: heightAt(x, z), angle, turn: random() * Math.PI * 2, size: 0.75 + random() * 0.3 }
    }).filter((palm) => clearOfDecks(palm.x, palm.z, 1.2)),
  )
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
    rimPalms,
    sandbankPalms: sandbankPalms(),
    lighthouse: { x: ISLETS[0].x, z: ISLETS[0].z, y: heightAt(ISLETS[0].x, ISLETS[0].z) },
  }
}
