/**
 * @file components/island/petFigure.js
 * @description The pet shop's dogs, in the island's toon look (modelPieces), built from a breed's
 * `look` (config/islandPets.js): one dog's skeleton stretched for longer or shorter legs and
 * bodies, with each breed's coat and markings, ears, tail, snout and fluff. Each breed's parts are
 * built once and shared by every dog of that breed; Pets (posePet) and the shop's puppies pose them.
 * The seal (look.kind 'seal') is built on the same rig: a long low body, its front flippers as its
 * two legs and its tail flippers as its tail, so it poses with the dogs. And the kennel the pet shop has on show.
 *
 * The frame: +z ahead, y up, metres, before the breed's `size` scales the whole dog.
 */

import { limb, model, piece } from './modelPieces'

// --- Measurements, for a breed ---

/**
 * Where a breed's body hangs from and its legs, neck and tail attach (a golden retriever's at legs
 * 1, body 1, girth 1): what posePet and the rig need.
 */
export function petDims(look) {
  if (look.kind === 'seal') return sealDims(look)
  const legs = look.legs ?? 1
  const body = look.body ?? 1
  const girth = look.girth ?? 1
  const legLength = 0.4 * legs
  const toShoulders = 0.48 * body
  const across = 0.095 * girth
  return {
    hipsY: 0.04 + legLength,
    toShoulders,
    legLength,
    legRoots: [
      { side: -1, front: true, at: [-across, -0.03, toShoulders] },
      { side: 1, front: true, at: [across, -0.03, toShoulders] },
      { side: -1, front: false, at: [-across, -0.02, 0.02] },
      { side: 1, front: false, at: [across, -0.02, 0.02] },
    ],
    neck: [0, 0.15 * girth, toShoulders + 0.12],
    tailRoot: [0, 0.07 * girth, -0.1],
    // How high its name tag and speech bubbles float, before its size
    top: 0.75 + legLength + 0.15 * girth,
  }
}

/** A seal's measurements: lying on its belly, front flippers out to the sides, no hind legs. */
function sealDims(look) {
  const girth = look.girth ?? 1
  const toShoulders = 0.48 * (look.body ?? 1)
  const legLength = 0.1
  return {
    hipsY: 0.17 * girth,
    toShoulders,
    legLength,
    legRoots: [
      { side: -1, front: true, at: [-0.17 * girth, -0.08, toShoulders - 0.06] },
      { side: 1, front: true, at: [0.17 * girth, -0.08, toShoulders - 0.06] },
    ],
    neck: [0, 0.12 * girth, toShoulders + 0.12],
    tailRoot: [0, -0.03, -0.12],
    top: 0.75 + 0.15 * girth,
    seal: true,
  }
}

// --- Parts ---

const built = new Map()

/** A point on the barrel's skin: `u` along it (-1 back to 1 front), `a` round it (0 on top, ±π/2 the sides). */
const onBarrel = (dims, rx, ry, rz, u, a, out = 1.02) => {
  const ring = Math.sqrt(Math.max(0, 1 - u * u))
  return [Math.sin(a) * rx * ring * out, Math.cos(a) * ry * ring * out, dims.toShoulders / 2 + rz * u * out]
}

// A Dalmatian's spots: where each sits on the barrel (along, round) and how big, fixed so every
// Dalmatian wears the same coat
const SPOTS = [
  [0.55, -0.5, 1],
  [0.2, 0.3, 0.8],
  [-0.3, -0.2, 1.1],
  [-0.65, 0.6, 0.9],
  [0.7, 0.9, 0.7],
  [0.05, -1.1, 0.9],
  [-0.45, 1.2, 1],
  [0.35, 1.45, 0.8],
  [-0.1, 0.95, 0.7],
  [0.45, -1.4, 1],
  [-0.75, -0.9, 0.8],
]

/** A breed's moving parts (body, head, tail, leg, ball), built on first use. */
export function petParts(breed) {
  if (built.has(breed.id)) return built.get(breed.id)
  if (breed.look.kind === 'seal') {
    const parts = sealParts(breed.look)
    built.set(breed.id, parts)
    return parts
  }
  const look = breed.look
  const dims = petDims(look)
  const girth = look.girth ?? 1
  const bodyLength = look.body ?? 1
  const snout = look.snout ?? 1
  const { coat } = look
  const dark = look.dark ?? coat
  const light = look.light ?? coat
  const mark = look.mark ?? dark
  const socks = look.socks ?? coat
  const eyes = look.eyes ?? '#2a1d18'
  const nose = look.nose ?? '#2a1d18'
  const collar = look.collar ?? '#d6404f'
  const fluff = look.fluff ?? 0
  const T = dims.toShoulders
  const mid = T / 2
  const rx = 0.17 * girth
  const ry = 0.165 * girth
  const rz = 0.34 * bodyLength

  // Body: a barrel stretched for the breed, its markings over the top
  const bodyInked = [
    piece('ball', coat, [0, 0, mid], [rx, ry, rz]),
    piece('ball', coat, [0, 0.015, T - 0.02], [0.165 * girth, 0.18 * girth, 0.17]),
    piece('ball', coat, [0, 0.005, 0.02], [0.158 * girth, 0.16 * girth, 0.15]),
  ]
  const bodyPlain = [
    piece('ball', light, [0, -0.06 * girth, T + 0.08], [0.11 * girth, 0.13 * girth, 0.09]),
    piece('ball', light, [0, -0.11 * girth, mid], [0.12 * girth, 0.06 * girth, 0.26 * bodyLength]),
    piece('ring', collar, [0, 0.11 * girth, T + 0.06], [0.11 * girth, 0.16, 0.11 * girth], [1.1, 0, 0]),
    piece('ball', '#f4c95d', [0, 0.02, T + 0.17], [0.022, 0.022, 0.01]),
  ]
  if (look.pattern === 'saddle' || look.pattern === 'tricolor') {
    // A dark blanket over the back, from the shoulders to the rump
    bodyPlain.push(piece('ball', look.pattern === 'saddle' ? mark : coat, [0, 0.07 * girth, mid - 0.02], [rx * 1.01, ry * 0.62, rz * 0.82]))
  }
  if (look.pattern === 'tricolor') {
    // Rust on the cheeks of the chest and over the legs' tops
    bodyPlain.push(piece('ball', mark, [0, -0.02, T + 0.02], [0.13 * girth, 0.1, 0.09]))
  }
  if (look.pattern === 'spots') {
    for (const [u, a, s] of SPOTS) bodyPlain.push(piece('ball', mark, onBarrel(dims, rx, ry, rz, u, a, 0.97), [0.032 * s, 0.032 * s, 0.032 * s]))
  }
  if (fluff > 0) {
    // A ruff round the neck and chest
    bodyInked.push(piece('ball', look.pattern === 'blaze' ? light : coat, [0, 0.03 * girth, T + 0.05], [0.18 * girth * (1 + fluff * 0.2), 0.2 * girth * (1 + fluff * 0.15), 0.14 + fluff * 0.03]))
  }
  if (look.poms) {
    // A poodle's clip: a big puff on the chest and one on the rump
    bodyInked.push(piece('ball', coat, [0, 0.02, T + 0.02], [0.19 * girth, 0.21 * girth, 0.17]))
    bodyInked.push(piece('ball', coat, [0, 0.02, 0.0], [0.17 * girth, 0.18 * girth, 0.14]))
  }
  const body = model(bodyInked, bodyPlain)

  // Head: a round skull and a snout as long as the breed's, eyes, a nose and its ears
  const snoutZ = 0.04 + 0.1 * snout
  const muzzle = look.pattern === 'mask' && look.mark !== light ? mark : light
  const snoutColour = look.pattern === 'mask' && look.mark !== light ? mark : coat
  const headInked = [piece('ball', coat, [0, 0.07, 0.02], [0.12, 0.115, 0.125]), piece('ball', snoutColour, [0, 0.02, snoutZ], [0.07, 0.06, 0.1 * snout])]
  const ear = (side) => {
    switch (look.ears) {
      case 'prick':
        return [piece('cone', dark, [side * 0.07, 0.19, -0.005], [0.045, 0.11, 0.03], [0, 0, -side * 0.22])]
      case 'bat':
        return [piece('cone', dark, [side * 0.085, 0.18, 0], [0.065, 0.15, 0.03], [0, 0, -side * 0.42])]
      case 'fold':
        return [piece('ball', dark, [side * 0.088, 0.155, 0.005], [0.05, 0.045, 0.034], [0.5, 0, side * 0.5])]
      case 'long':
        return [piece('ball', dark, [side * 0.112, -0.005, 0], [0.042, 0.15, 0.072], [0.05, 0, side * 0.16])]
      default:
        return [piece('ball', dark, [side * 0.105, 0.03, -0.01], [0.04, 0.1, 0.065], [0.1, 0, side * 0.28])]
    }
  }
  headInked.push(...ear(-1), ...ear(1))
  if (look.poms) headInked.push(piece('ball', coat, [0, 0.17, 0.0], [0.1, 0.07, 0.1]))
  const headPlain = [
    piece('ball', muzzle, [0, -0.005, snoutZ + 0.01], [0.058, 0.04, 0.085 * snout]),
    piece('ball', nose, [0, 0.05, 0.035 + 0.2 * snout], [0.03, 0.024, 0.022]),
    ...[-1, 1].flatMap((side) => [
      piece('ball', eyes, [side * 0.052, 0.1, 0.105], [0.018, 0.02, 0.012]),
      piece('ball', '#ffffff', [side * 0.048, 0.108, 0.115], [0.005, 0.005, 0.003]),
      piece('ball', dark, [side * 0.05, 0.13, 0.1], [0.02, 0.006, 0.008]),
    ]),
    piece('ball', '#ef7f93', [0, -0.03, 0.07 + 0.1 * snout], [0.026, 0.01, 0.045], [0.35, 0, 0]),
  ]
  if (look.ears === 'prick' || look.ears === 'bat') {
    // The pink inside of upright ears
    const big = look.ears === 'bat'
    for (const side of [-1, 1]) headPlain.push(piece('cone', '#f2b8b0', [side * (big ? 0.083 : 0.07), big ? 0.17 : 0.18, 0.018], [big ? 0.042 : 0.028, big ? 0.1 : 0.075, 0.01], [0, 0, -side * (big ? 0.42 : 0.22)]))
  }
  if (look.pattern === 'blaze' || look.pattern === 'tricolor') headPlain.push(piece('ball', look.pattern === 'blaze' ? mark : light, [0, 0.135, 0.085], [0.028, 0.065, 0.045], [0.6, 0, 0]))
  if (look.pattern === 'mask' && look.mark === light) {
    // A husky's pale face: cheeks and brows in its light colour
    for (const side of [-1, 1]) headPlain.push(piece('ball', light, [side * 0.06, 0.035, 0.085], [0.055, 0.055, 0.06]))
  }
  if (look.pattern === 'tricolor') for (const side of [-1, 1]) headPlain.push(piece('ball', mark, [side * 0.05, 0.135, 0.098], [0.014, 0.01, 0.008]))
  const head = model(headInked, headPlain)

  // Tail
  let tail
  switch (look.tail) {
    case 'otter':
      tail = model([limb(coat, [0, 0, 0], [0, 0.03, -0.18], 0.046), limb(coat, [0, 0.03, -0.18], [0, 0.07, -0.3], 0.03)])
      break
    case 'whip':
      tail = model([limb(coat, [0, 0, 0], [0, 0.08, -0.17], 0.024), limb(look.pattern === 'saddle' ? light : coat, [0, 0.08, -0.17], [0, 0.15, -0.29], 0.017)])
      break
    case 'curl':
      tail = model([limb(coat, [0, 0, 0], [0, 0.12, -0.04], 0.042), limb(coat, [0, 0.12, -0.04], [0, 0.17, 0.06], 0.04)], [piece('ball', light, [0, 0.16, 0.08], [0.035, 0.03, 0.035])])
      break
    case 'stub':
      tail = model([piece('ball', coat, [0, 0.02, -0.03], [0.04, 0.035, 0.045])])
      break
    case 'pom':
      tail = model([limb(coat, [0, 0, 0], [0, 0.12, -0.1], 0.018), piece('ball', coat, [0, 0.15, -0.13], 0.06)])
      break
    default:
      tail = model([limb(coat, [0, 0, 0], [0, 0.1, -0.16], 0.035), limb(coat, [0, 0.1, -0.16], [0, 0.16, -0.3], 0.03)], [limb(light, [0, 0.06, -0.12], [0, 0.12, -0.27], 0.022)])
  }

  // A leg: hanging from its root, its lower half in the breed's socks, a paw turned forward
  const L = dims.legLength
  const thick = 0.046 * Math.min(1.12, Math.max(0.78, girth))
  const leg = model(
    [limb(coat, [0, 0, 0], [0, -L * 0.5, 0.008], thick), limb(socks, [0, -L * 0.5, 0.008], [0, -L + 0.02, 0.015], thick * 0.95)],
    [piece('ball', socks === coat ? light : socks, [0, -L, 0.035], [0.05, 0.032, 0.066]), ...(look.poms ? [piece('ball', coat, [0, -L + 0.07, 0.015], [0.065, 0.06, 0.065])] : [])],
  )

  const ball = model([piece('ball', '#d7ef4a', [0, 0, 0], 0.055)], [piece('ring', '#ffffff', [0, 0, 0], [0.056, 0.4, 0.056], [0, 0, Math.PI / 2])])

  const parts = { body, head, tail, leg, ball, dims }
  built.set(breed.id, parts)
  return parts
}

/**
 * A seal's parts on the dogs' rig: a long, smooth body tapering to the back, a pale belly and soft
 * mottles; a round head with big dark eyes, a whiskered muzzle and no ears; its front flippers as
 * its legs, and its tail flippers fanned behind as its tail. The same ball to carry.
 */
function sealParts(look) {
  const dims = sealDims(look)
  const g = look.girth ?? 1
  const T = dims.toShoulders
  const { coat } = look
  const dark = look.dark ?? coat
  const light = look.light ?? coat
  const eyes = look.eyes ?? '#1d1a1f'
  const nose = look.nose ?? '#2b2427'
  const collar = look.collar ?? '#3f8fd1'

  const body = model(
    [
      piece('ball', coat, [0, 0, T * 0.42], [0.2 * g, 0.16 * g, 0.5]),
      piece('ball', coat, [0, 0.015, T - 0.02], [0.19 * g, 0.175 * g, 0.2]),
    ],
    [
      piece('ball', light, [0, -0.075 * g, T * 0.45], [0.17 * g, 0.085 * g, 0.44]),
      piece('ring', collar, [0, 0.08 * g, T + 0.06], [0.12 * g, 0.16, 0.12 * g], [1.1, 0, 0]),
      piece('ball', '#f4c95d', [0, 0.0, T + 0.18], [0.022, 0.022, 0.01]),
      // Soft mottles along the back
      ...[-1, 1].flatMap((side) => [0.05, 0.3, 0.55].map((along, k) => piece('ball', dark, [side * (0.09 + (k % 2) * 0.03), 0.13 * g, T * along], [0.03, 0.01, 0.045]))),
    ],
  )

  const head = model(
    [piece('ball', coat, [0, 0.05, 0.04], [0.13, 0.12, 0.13])],
    [
      piece('ball', light, [0, 0, 0.14], [0.08, 0.06, 0.07]),
      piece('ball', nose, [0, 0.03, 0.205], [0.028, 0.02, 0.015]),
      ...[-1, 1].flatMap((side) => [
        piece('ball', eyes, [side * 0.06, 0.08, 0.11], [0.026, 0.03, 0.018]),
        piece('ball', '#ffffff', [side * 0.054, 0.092, 0.124], [0.007, 0.007, 0.004]),
        // Whisker spots on the muzzle
        ...[0, 1, 2].map((k) => piece('ball', dark, [side * (0.03 + k * 0.016), 0.005 - k * 0.006, 0.19 - k * 0.008], [0.006, 0.006, 0.004])),
      ]),
      piece('ball', '#ef7f93', [0, -0.03, 0.16], [0.022, 0.008, 0.03], [0.35, 0, 0]),
    ],
  )

  // Tail flippers: the body tapering back to a fan of two flippers
  const tail = model(
    [piece('ball', coat, [0, 0, -0.1], [0.11 * g, 0.08 * g, 0.18])],
    [...[-1, 1].map((side) => piece('ball', dark, [side * 0.06, -0.02, -0.3], [0.075, 0.02, 0.1], [0, side * 0.45, 0]))],
  )

  // A front flipper, reaching down and forward from the shoulder
  const leg = model([limb(coat, [0, 0, 0], [0, -0.06, 0.04], 0.04)], [piece('ball', dark, [0, -0.08, 0.09], [0.05, 0.018, 0.1])])

  const ball = model([piece('ball', '#d7ef4a', [0, 0, 0], 0.055)], [piece('ring', '#ffffff', [0, 0, 0], [0.056, 0.4, 0.056], [0, 0, Math.PI / 2])])

  return { body, head, tail, leg, ball, dims }
}

/** The ink its outline is drawn in: a dark shade of its own coat. */
export const petInk = (breed) => {
  const hex = breed.look.dark ?? breed.look.coat
  const value = parseInt(hex.slice(1), 16)
  const shade = (shift) => Math.round(((value >> shift) & 255) * 0.42)
  return `#${[16, 8, 0].map((shift) => shade(shift).toString(16).padStart(2, '0')).join('')}`
}

let kennel = null

/** A wooden kennel with a red roof and an arched door, in its own frame (+z out of the door). */
export function kennelModel() {
  if (kennel) return kennel
  const wood = '#d9a066'
  const plank = '#c48b52'
  const roof = '#c94f4a'
  kennel = model(
    [
      piece('box', wood, [0, 0.42, 0], [1.2, 0.84, 1.3]),
      // The gables: a square turned on its corner, its upper half above the walls
      piece('box', wood, [0, 0.84, 0], [0.85, 0.85, 1.28], [0, 0, Math.PI / 4]),
      piece('box', roof, [0.33, 1.18, 0], [0.98, 0.07, 1.46], [0, 0, -Math.PI / 4]),
      piece('box', roof, [-0.33, 1.18, 0], [0.98, 0.07, 1.46], [0, 0, Math.PI / 4]),
    ],
    [
      // Planks along the walls, a ridge on the roof, and the dark arched door
      ...[0.2, 0.42, 0.64].flatMap((y) => [-1, 1].map((side) => piece('box', plank, [side * 0.605, y, 0], [0.012, 0.03, 1.28]))),
      piece('box', '#a8403c', [0, 1.5, 0], [0.09, 0.09, 1.5], [0, 0, Math.PI / 4]),
      piece('box', '#3a2418', [0, 0.28, 0.655], [0.5, 0.56, 0.02]),
      piece('ball', '#3a2418', [0, 0.56, 0.655], [0.25, 0.25, 0.012]),
    ],
  )
  return kennel
}
