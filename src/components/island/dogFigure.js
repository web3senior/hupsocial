/**
 * @file components/island/dogFigure.js
 * @description Coco's models, in the island's toon look (modelPieces): the golden retriever in
 * parts that move (body, head, tail, legs, the ball he carries), and his home (kennel, food bowl,
 * bed). Each part is built once and shared; IslandDog poses them.
 *
 * His frame: +z ahead, y up, metres. The body hangs from a pivot over his hips (`HIPS`), so he
 * sits by tipping it up; the legs hang from his shoulders and hips, the head from his neck.
 */

import * as THREE from 'three'
import { limb, model, piece } from './modelPieces'

// --- Colours ---

const COAT = '#d99a4e'
const COAT_DARK = '#b97a35'
const CREAM = '#f3d9a4'
const NOSE = '#2a1d18'
const TONGUE = '#ef7f93'
const COLLAR = '#d6404f'
const TAG = '#f4c95d'
export const DOG_INK = '#5a3a1a'

// --- Measurements ---

/** The pivot over his hips the body hangs from, and how far ahead of it his shoulders are. */
export const HIPS = { y: 0.44, toShoulders: 0.48 }
/** Where each leg hangs from, in the body's frame (from the hip pivot): front pair, then back pair. */
export const LEG_ROOTS = [
  { side: -1, front: true, at: [-0.095, -0.03, HIPS.toShoulders] },
  { side: 1, front: true, at: [0.095, -0.03, HIPS.toShoulders] },
  { side: -1, front: false, at: [-0.095, -0.02, 0.02] },
  { side: 1, front: false, at: [0.095, -0.02, 0.02] },
]
/** Where his neck holds the head, and the tail's root, in the body's frame. */
export const NECK = [0, 0.15, 0.6]
export const TAIL_ROOT = [0, 0.07, -0.1]
export const LEG_LENGTH = 0.4

let parts = null

/** The dog's moving parts, built on first use. */
export function dogParts() {
  if (parts) return parts
  const mid = HIPS.toShoulders / 2

  // Body: a long barrel, fuller at the chest, a cream chest ruff and a red collar with a gold tag
  const body = model(
    [
      piece('ball', COAT, [0, 0, mid], [0.17, 0.165, 0.34]),
      piece('ball', COAT, [0, 0.015, HIPS.toShoulders - 0.02], [0.165, 0.18, 0.17]),
      piece('ball', COAT, [0, 0.005, 0.02], [0.158, 0.16, 0.15]),
    ],
    [
      piece('ball', CREAM, [0, -0.06, HIPS.toShoulders + 0.08], [0.11, 0.13, 0.09]),
      piece('ball', CREAM, [0, -0.11, mid], [0.12, 0.06, 0.26]),
      piece('ring', COLLAR, [0, 0.11, HIPS.toShoulders + 0.06], [0.11, 0.16, 0.11], [1.1, 0, 0]),
      piece('ball', TAG, [0, 0.02, HIPS.toShoulders + 0.17], [0.022, 0.022, 0.01]),
    ],
  )

  // Head: a round skull, a soft snout with a black nose, eyes with a glint, ears that flop down
  // (pivoting at the neck: +z ahead)
  const ear = (side) => piece('ball', COAT_DARK, [side * 0.105, 0.03, -0.01], [0.04, 0.1, 0.065], [0.1, 0, side * 0.28])
  const head = model(
    [
      piece('ball', COAT, [0, 0.07, 0.02], [0.12, 0.115, 0.125]),
      piece('ball', COAT, [0, 0.02, 0.14], [0.07, 0.06, 0.1]),
      ear(-1),
      ear(1),
    ],
    [
      piece('ball', CREAM, [0, -0.005, 0.15], [0.058, 0.04, 0.085]),
      piece('ball', NOSE, [0, 0.05, 0.235], [0.03, 0.024, 0.022]),
      ...[-1, 1].flatMap((side) => [
        piece('ball', NOSE, [side * 0.052, 0.1, 0.105], [0.018, 0.02, 0.012]),
        piece('ball', '#ffffff', [side * 0.048, 0.108, 0.115], [0.005, 0.005, 0.003]),
        piece('ball', COAT_DARK, [side * 0.05, 0.13, 0.1], [0.02, 0.006, 0.008]),
      ]),
      // A happy dog's tongue, out a little
      piece('ball', TONGUE, [0, -0.03, 0.17], [0.026, 0.01, 0.045], [0.35, 0, 0]),
    ],
  )

  // Tail: a feathered plume, curving up and back from its root
  const tail = model([limb(COAT, [0, 0, 0], [0, 0.1, -0.16], 0.035), limb(COAT, [0, 0.1, -0.16], [0, 0.16, -0.3], 0.03)], [limb(CREAM, [0, 0.06, -0.12], [0, 0.12, -0.27], 0.022)])

  // A leg: hanging from its root, a paw at the bottom turned forward
  const leg = model([limb(COAT, [0, 0, 0], [0, -LEG_LENGTH + 0.02, 0.015], 0.046)], [piece('ball', CREAM, [0, -LEG_LENGTH, 0.035], [0.05, 0.032, 0.066])])

  // His tennis ball, held in his mouth
  const ball = model([piece('ball', '#d7ef4a', [0, 0, 0], 0.055)], [piece('ring', '#ffffff', [0, 0, 0], [0.056, 0.4, 0.056], [0, 0, Math.PI / 2])])

  parts = { body, head, tail, leg, ball }
  return parts
}

let hat = null

/**
 * A Santa hat for his head (a season's `santaHat` piece), in the head's frame: a fur brim round the
 * top of the skull, the red cap flopping back, a white pompom at its tip.
 */
export function santaHat() {
  if (hat) return hat
  hat = model(
    [
      piece('cone', '#d6303f', [0, 0.25, -0.02], [0.095, 0.2, 0.095], [-0.35, 0, 0]),
      piece('ring', '#fbfbf7', [0, 0.165, 0.0], [0.112, 0.28, 0.112], [-0.12, 0, 0]),
    ],
    [piece('ball', '#fbfbf7', [0, 0.344, -0.054], 0.036)],
  )
  return hat
}

let home = null

/**
 * His home, in the kennel's frame (+z out of the door): a wooden kennel with a red roof and an
 * arched door, his name over it, a blue food bowl and a round bed.
 */
export function dogHome() {
  if (home) return home
  const wood = '#d9a066'
  const plank = '#c48b52'
  const roof = '#c94f4a'
  const kennel = model(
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
      // A name board over the door
      piece('box', '#fff1d6', [0, 0.98, 0.66], [0.5, 0.14, 0.02]),
    ],
  )
  const bowl = model([piece('rod', '#3d7bd9', [0, 0.045, 0], [0.17, 0.09, 0.17])], [piece('ball', '#8a5428', [0, 0.09, 0], [0.135, 0.03, 0.135]), piece('ring', '#ffffff', [0, 0.06, 0], [0.172, 0.25, 0.172])])
  const bed = model([piece('rod', '#4f86c6', [0, 0.05, 0], [0.5, 0.1, 0.5]), piece('ring', '#3b6ea8', [0, 0.1, 0], [0.47, 0.6, 0.47])], [piece('rod', '#f3e3c3', [0, 0.085, 0], [0.4, 0.04, 0.4])])
  home = { kennel, bowl, bed }
  return home
}

/** The kennel's name board, painted once: his name in brown on cream. */
export function nameBoardTexture(name) {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 72
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff1d6'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.fillStyle = '#6b3d1c'
  context.font = 'bold 44px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillText(name.toUpperCase(), 128, 38)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}
