/**
 * @file components/island/pirateIslandModel.js
 * @description Skull Cove, the pirates' island, as plain three.js: the skull rock (vines, a lantern
 * in its eye, a crow's nest on its crown), the tavern with its striped awning, the pirates' table,
 * the cannon fort, the tent and spyglass up the cliff with stairs and torches, two stilt huts, the
 * rope bridge to the treasure islet, the open chest spilling gold, the parrot on its post, sea
 * stacks, shore rocks, coral and starfish. Everything is built in the cove's own frame (terrain
 * coveAt: +z toward the main island) at the land's real height, painted in vertex colours and merged
 * into three meshes: an inked body, its outline hull and the warm lit windows and flames. What moves
 * (the waterfall, smoke, flags, the sloop, the pirates, the boats) is drawn by PirateIsland.
 */

import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { COVE, COVE_HUT_PORCH, COVE_HUT_WALK, COVE_ROPE_BRIDGE, coveAt, deckHeight, heightAt } from './terrain'

// --- Colours ---

const BONE = '#e9ddc4'
const BONE_DARK = '#d5c6a8'
const HOLLOW = '#2b2220'
const STONE = ['#a69c93', '#8f857d', '#b6ada3']
const MOSS = '#6aad55'
const VINE = '#4f9a45'
const LEAF = '#7cc25f'
const WOOD = '#9a6a3c'
const WOOD_DARK = '#6b4630'
const PLANK = '#c9935c'
const ROPE = '#cfae72'
const STRAW = '#e2b85e'
const STRAW_DARK = '#c99a45'
const GOLD = '#ffcf3f'
const IRON = '#34343c'
const RED = '#d8423a'
const CREAM = '#fff2dc'

/** The cove's land height at a point in its frame. */
export const coveGround = (x, z) => {
  const at = coveAt(x, z)
  return heightAt(at.x, at.z)
}

// --- Building blocks ---

/** A small seeded random stream (mulberry32), returning 0–1. */
const seeded = (seed) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A lumpy boulder: an icosahedron with its corners pushed in and out, smooth normals so its outline holds. */
const boulder = (seed) => {
  const random = seeded(seed)
  const geometry = mergeVertices(new THREE.IcosahedronGeometry(1, 1).deleteAttribute('normal').deleteAttribute('uv'))
  const position = geometry.attributes.position
  for (let i = 0; i < position.count; i++) {
    const push = 0.82 + random() * 0.32
    position.setXYZ(i, position.getX(i) * push, position.getY(i) * push, position.getZ(i) * push)
  }
  geometry.computeVertexNormals()
  return geometry
}

const SHAPES = {
  box: new THREE.BoxGeometry(1, 1, 1),
  ball: new THREE.SphereGeometry(1, 16, 12),
  rod: new THREE.CylinderGeometry(1, 1, 1, 10),
  rod6: new THREE.CylinderGeometry(1, 1, 1, 6),
  cone: new THREE.ConeGeometry(1, 1, 10),
  pyramid: new THREE.ConeGeometry(1, 1, 4),
  tri: new THREE.ConeGeometry(1, 1, 3),
  disc: new THREE.CylinderGeometry(1, 1, 1, 18),
  ring: new THREE.TorusGeometry(1, 0.12, 6, 20),
  rocks: [boulder(11), boulder(29), boulder(47)],
}

/** The parts collected while building: inked (outlined), plain (no outline) and glowing. */
let parts = null
/** The frame parts are placed in now (the cove's, or a prop's inside it). */
let frame = new THREE.Matrix4()

const turnOf = (rotation) => new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation))

/** A geometry painted one colour, its own transform then the current frame's applied, ready to merge. */
function paint(geometry, color, matrix) {
  const placed = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(matrix).applyMatrix4(frame)
  for (const name of Object.keys(placed.attributes)) if (name !== 'position' && name !== 'normal') placed.deleteAttribute(name)
  const colors = new Float32Array(placed.attributes.position.count * 3)
  const c = new THREE.Color(color)
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i)
  placed.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return placed
}

/**
 * Adds one shape to a list ('inked', 'plain' or 'glow'), placed, sized and turned in the current
 * frame. `shape` is a SHAPES name, a geometry, or `rock` with a variant number.
 */
function add(list, shape, color, position = [0, 0, 0], scale = 1, rotation = [0, 0, 0]) {
  const geometry = typeof shape === 'string' ? SHAPES[shape] : shape
  const size = Array.isArray(scale) ? scale : [scale, scale, scale]
  const matrix = new THREE.Matrix4().compose(new THREE.Vector3(...position), turnOf(rotation), new THREE.Vector3(...size))
  parts[list].push(paint(geometry, color, matrix))
}

const inked = (...args) => add('inked', ...args)
const plain = (...args) => add('plain', ...args)
const glow = (...args) => add('glow', ...args)
const rock = (variant, color, position, scale, rotation = [0, 0, 0]) => inked(SHAPES.rocks[variant % 3], color, position, scale, rotation)

/** Builds inside a prop's own frame: at (x, y, z) of the current frame, turned `turn` about y. */
function within(x, y, z, turn, draw) {
  const saved = frame
  frame = saved.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), turnOf([0, turn, 0]), new THREE.Vector3(1, 1, 1)))
  draw()
  frame = saved
}

/** Builds at a set piece's spot in the cove, standing on the land there. */
const onGround = (spot, turn, draw) => within(spot.x, coveGround(spot.x, spot.z), spot.z, turn, draw)

/** A rod `radius` thick from point a to point b (arrays), for posts, legs and struts. */
function strut(list, color, a, b, radius) {
  const from = new THREE.Vector3(...a)
  const to = new THREE.Vector3(...b)
  const direction = to.clone().sub(from)
  const matrix = new THREE.Matrix4().compose(
    from.clone().add(to).multiplyScalar(0.5),
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize()),
    new THREE.Vector3(radius, direction.length(), radius),
  )
  parts[list].push(paint(SHAPES.rod6, color, matrix))
}

/** A rope or vine through points (arrays), as a thin tube. */
function tube(list, color, points, radius, segments = 24) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)))
  parts[list].push(paint(new THREE.TubeGeometry(curve, segments, radius, 5, false), color, new THREE.Matrix4()))
}

// --- The skull rock ---

// Its crown's middle and size, in its own frame (front +z, on the ground at y = 0)
const CROWN = { y: 6.6, x: 4.7, h: 4.5, z: 4.3 }
/** A point on the crown's surface at azimuth `around` (0 is the face) and `down` radians from the top, `out` past it. */
const onCrown = (around, down, out = 0.12) => [
  (CROWN.x + out) * Math.sin(down) * Math.sin(around),
  CROWN.y + (CROWN.h + out) * Math.cos(down),
  (CROWN.z + out) * Math.sin(down) * Math.cos(around),
]

/** The skull's top, where the crow's nest stands, in its own frame. */
export const NEST = { x: 0.9, y: 10.9, z: -1.2, height: 3.1 }
/** The lantern in its left eye (left seen from the front), in its own frame. */
export const SKULL_LANTERN = [-1.75, 5.45, 3.95]
/** The ledge the waterfall pours from, and where it lands, in the skull's frame. */
export const FALLS_FROM = [-5.2, 7.4, 1.4]
export const FALLS_TO = [-7.3, 0, 3.4]

function skullRock() {
  // The crown and the face below it
  inked('ball', BONE, [0, CROWN.y, 0], [CROWN.x, CROWN.h, CROWN.z])
  inked('ball', BONE, [0, 4.1, 0.9], [3.7, 2.7, 3.3])
  for (const side of [1, -1]) inked('ball', BONE, [2.6 * side, 4.6, 2.2], [1.35, 1.05, 1.25])
  // The brow over the eyes, the eyes' hollows and the nose
  inked('ball', BONE, [0, 7.05, 3.3], [3.7, 0.72, 1.25])
  for (const side of [1, -1]) {
    plain('ball', HOLLOW, [1.75 * side, 5.6, 3.5], [1.2, 1.35, 0.8])
    plain('ball', '#120d0c', [1.75 * side, 5.55, 3.62], [0.85, 1, 0.7])
  }
  plain('tri', HOLLOW, [0, 4.35, 3.95], [0.55, 0.95, 0.35], [0, Math.PI, 0])
  // The mouth: a dark cave under a row of hanging teeth, its jaw rocks either side
  plain('ball', '#1a1312', [0, 1.6, 3.05], [2.4, 1.75, 1.25])
  for (let k = -3; k <= 3; k++) {
    const angle = k * 0.21
    inked('cone', CREAM, [3.05 * Math.sin(angle), 2.85, 0.9 + 3.05 * Math.cos(angle)], [0.26, 0.75, 0.24], [Math.PI, 0, 0])
  }
  for (const side of [1, -1]) {
    inked('ball', BONE_DARK, [2.55 * side, 1.7, 1.9], [1.5, 1.9, 1.9])
    rock(side > 0 ? 0 : 1, STONE[1], [2.9 * side, 0.6, 3.3], [1.2, 0.9, 1])
  }
  // Rocks heaped round its foot and buttressing its back and sides
  const random = seeded(7)
  for (let k = 0; k < 16; k++) {
    const angle = (k / 16) * Math.PI * 2 + 0.2
    if (Math.abs(angle - Math.PI * 2) < 0.75 || angle < 0.75) continue
    const out = 4.4 + random() * 1.4
    const size = 1.3 + random() * 1.1
    rock(k, STONE[k % 3], [Math.sin(angle) * out, 0.4 + random() * 0.8, Math.cos(angle) * out], [size, size * 0.85, size], [0, random() * 6, 0])
  }
  rock(0, STONE[0], [-4.3, 3.6, -0.6], [2.2, 2.6, 2.1])
  rock(1, STONE[2], [4.4, 3.2, -0.9], [2, 2.4, 2])
  rock(2, STONE[1], [0, 3.2, -4.1], [3, 3, 2.2])
  rock(1, STONE[0], [-5.1, 6.2, 0.2], [1.6, 1.5, 1.7])
  rock(2, STONE[2], [-5.6, 1.6, 2.4], [1.5, 1.4, 1.4])
  // Moss on the crown and its ledges, vines trailing down, leaves along them
  inked('ball', MOSS, [0.2, 10.55, -0.5], [3.1, 0.85, 2.7])
  inked('ball', MOSS, [3.3, 8.6, -1.4], [1.4, 0.5, 1.4], [0, 0, -0.6])
  inked('ball', MOSS, [-3.4, 8.9, -1], [1.3, 0.5, 1.3], [0, 0, 0.6])
  for (const [around, length] of [[0.8, 1.7], [1.15, 1.95], [-0.82, 1.8], [-1.25, 1.6], [2.4, 1.9], [-2.3, 1.8], [0.45, 0.95], [-0.4, 0.85]]) {
    const points = []
    for (let k = 0; k <= 10; k++) {
      const down = 0.3 + (k / 10) * length
      points.push(onCrown(around + 0.12 * Math.sin(k * 1.3 + around * 3), down, 0.14))
    }
    tube('inked', VINE, points, 0.11)
    for (let k = 2; k <= 10; k += 2) {
      const down = 0.3 + (k / 10) * length
      inked('ball', LEAF, onCrown(around + 0.12 * Math.sin(k * 1.3 + around * 3) + (k % 4 ? 0.07 : -0.07), down, 0.22), [0.26, 0.1, 0.18], [0.4, around, 0.3])
    }
  }
  // The lantern in its left eye, hung from a hook
  const [lx, ly, lz] = SKULL_LANTERN
  plain('box', IRON, [lx, ly + 0.32, lz], [0.42, 0.08, 0.42])
  plain('box', IRON, [lx, ly - 0.3, lz], [0.42, 0.08, 0.42])
  glow('box', '#ffd27a', [lx, ly, lz], [0.34, 0.52, 0.34])
  strut('plain', IRON, [lx, ly + 0.36, lz], [lx, ly + 0.72, lz - 0.35], 0.03)
  // The crow's nest on top: a mast, a round lookout with a rail, struts under it
  const { x, y, z, height } = NEST
  inked('rod', WOOD_DARK, [x, y + height / 2, z], [0.15, height, 0.15])
  inked('rod', WOOD, [x, y + height - 0.1, z], [0.9, 0.2, 0.9])
  inked('ring', WOOD_DARK, [x, y + height + 0.55, z], [0.9, 0.9, 0.9], [Math.PI / 2, 0, 0])
  for (let k = 0; k < 8; k++) {
    const angle = (k / 8) * Math.PI * 2
    plain('box', WOOD_DARK, [x + Math.sin(angle) * 0.88, y + height + 0.25, z + Math.cos(angle) * 0.88], [0.07, 0.6, 0.07])
  }
  for (let k = 0; k < 4; k++) {
    const angle = (k / 4) * Math.PI * 2 + 0.6
    strut('plain', WOOD_DARK, [x + Math.sin(angle) * 0.16, y + height - 1.1, z + Math.cos(angle) * 0.16], [x + Math.sin(angle) * 0.82, y + height - 0.15, z + Math.cos(angle) * 0.82], 0.05)
  }
  inked('rod', WOOD_DARK, [x, y + height + 1.6, z], [0.06, 2.1, 0.06])
}

// --- The tavern ---

function gable(width, rise) {
  const shape = new THREE.Shape()
  shape.moveTo(-width / 2, 0)
  shape.lineTo(width / 2, 0)
  shape.lineTo(0, rise)
  shape.closePath()
  return new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: false }).translate(0, 0, -0.06).rotateY(Math.PI / 2)
}

/** Its sign: a mug of grog on a board, hung from an iron arm. */
function tavernSign() {
  inked('box', WOOD, [0, 0, 0], [0.95, 0.68, 0.08])
  plain('box', '#ffd36b', [-0.08, -0.04, 0.07], [0.3, 0.34, 0.04])
  plain('ball', '#fffaf0', [-0.08, 0.17, 0.08], [0.2, 0.08, 0.04])
  plain('ring', '#ffd36b', [0.12, -0.04, 0.07], [0.12, 0.12, 0.3])
  plain('ball', BONE, [0.3, 0.12, 0.08], [0.1, 0.1, 0.03])
  for (const side of [1, -1]) strut('plain', IRON, [0.3 * side, 0.34, 0], [0.3 * side, 0.55, 0], 0.015)
}

function tavern() {
  const front = 2.02
  inked('box', STONE[1], [0, 0.2, 0], [5.4, 0.45, 4.4])
  inked('box', '#f2e2c0', [0, 1.7, 0], [5, 2.6, 4])
  // Its timber frame
  for (const x of [-2.5, 2.5]) for (const z of [-2, 2]) plain('box', WOOD_DARK, [x, 1.75, z], [0.24, 2.7, 0.24])
  for (const x of [-1.45, 0.25]) plain('box', WOOD_DARK, [x, 1.75, front], [0.18, 2.6, 0.08])
  plain('box', WOOD_DARK, [0, 3, front], [5.1, 0.22, 0.1])
  plain('box', WOOD_DARK, [0, 0.55, front], [5.1, 0.16, 0.1])
  // The roof: a gable each end and two shingled slopes, its rows darker
  const rise = 1.7
  for (const side of [1, -1]) {
    inked(gable(4.1, rise), '#f2e2c0', [2.5 * side, 3, 0])
    inked('box', '#a24a34', [0, 3.9, 1.3 * side], [5.9, 0.22, 3.2], [0.6 * side, 0, 0])
    for (const k of [0.25, 0.55, 0.85]) plain('box', '#7f3727', [0, 3 + rise * (1 - k) + 0.17, (0.2 + 2.6 * k) * side], [5.92, 0.07, 0.1], [0.6 * side, 0, 0])
  }
  inked('box', '#7f3727', [0, 4.75, 0], [6, 0.24, 0.32])
  // Its chimney
  inked('box', STONE[0], [1.6, 4.6, -0.9], [0.8, 2, 0.8])
  inked('box', STONE[1], [1.6, 5.65, -0.9], [0.95, 0.2, 0.95])
  // Door, lit windows (front and sides) with their bars
  inked('box', WOOD_DARK, [-0.6, 1.35, front + 0.02], [1.05, 1.9, 0.1])
  plain('ball', GOLD, [-0.25, 1.35, front + 0.09], 0.06)
  glow('box', '#ffd98a', [1.3, 1.9, front + 0.01], [1, 0.85, 0.06])
  glow('box', '#ffd98a', [-2.05, 1.9, front + 0.01], [0.7, 0.8, 0.06])
  plain('box', WOOD_DARK, [1.3, 1.9, front + 0.05], [0.07, 0.85, 0.05])
  plain('box', WOOD_DARK, [1.3, 1.9, front + 0.05], [1, 0.07, 0.05])
  for (const side of [1, -1]) {
    glow('box', '#ffd98a', [2.51 * side, 1.9, 0.2], [0.06, 0.8, 1])
    plain('box', WOOD_DARK, [2.55 * side, 1.9, 0.2], [0.05, 0.07, 1])
  }
  // The striped awning over the front, its scalloped edge
  for (let k = 0; k < 9; k++) {
    const x = -2.4 + (k + 0.5) * (4.8 / 9)
    plain('box', k % 2 ? CREAM : RED, [x, 2.72, front + 0.55], [4.8 / 9 + 0.01, 0.06, 1.15], [0.38, 0, 0])
    inked('ball', k % 2 ? CREAM : RED, [x, 2.48, front + 1.08], [0.27, 0.16, 0.06])
  }
  for (const side of [1, -1]) strut('plain', WOOD_DARK, [2.35 * side, 2.45, front + 1.1], [2.35 * side, 2.9, front], 0.04)
  // The sign out on its arm
  plain('box', IRON, [2.95, 3.05, 1.6], [1.1, 0.06, 0.06])
  within(3.2, 2.55, 1.6, 0, tavernSign)
  // Barrels and crates round it, a lamp by the door
  for (const [x, z, turn] of [[3, 1.5, 0], [3.35, 0.55, 0.4], [-3, 2.35, 0.2]]) barrel(x, 0, z, turn)
  inked('box', '#b07a44', [-3.1, 0.35, 1.2], 0.7, [0, 0.3, 0])
  inked('box', '#c58b52', [-3.05, 1, 1.25], 0.55, [0, 0.9, 0])
  glow('box', '#ffcf6b', [0.4, 2.25, front + 0.2], [0.2, 0.3, 0.2])
  plain('box', IRON, [0.4, 2.45, front + 0.2], [0.26, 0.06, 0.26])
}

function barrel(x, y, z, turn = 0) {
  inked('rod', '#8a5a34', [x, y + 0.45, z], [0.38, 0.9, 0.38], [0, turn, 0])
  inked('ball', '#8a5a34', [x, y + 0.45, z], [0.42, 0.4, 0.42])
  for (const k of [0.15, 0.75]) plain('rod', '#4a3020', [x, y + k, z], [0.41, 0.06, 0.41])
}

/** The table outside, with its stools and the pirates' grog. */
function table() {
  inked('disc', WOOD, [0, 0.8, 0], [0.8, 0.1, 0.8])
  inked('rod', WOOD_DARK, [0, 0.4, 0], [0.1, 0.8, 0.1])
  inked('disc', WOOD_DARK, [0, 0.04, 0], [0.4, 0.08, 0.4])
  for (const side of [1, -1]) {
    inked('disc', WOOD, [1.15 * side, 0.46, 0], [0.3, 0.08, 0.3])
    for (let k = 0; k < 3; k++) {
      const angle = (k / 3) * Math.PI * 2
      strut('plain', WOOD_DARK, [1.15 * side + Math.sin(angle) * 0.2, 0, Math.cos(angle) * 0.2], [1.15 * side, 0.43, 0], 0.035)
    }
  }
  for (const [x, z] of [[0.35, 0.2], [-0.3, -0.25], [0.05, 0.45]]) {
    inked('rod', '#c9a06a', [x, 0.97, z], [0.08, 0.24, 0.08])
    plain('ball', '#fffaf0', [x, 1.1, z], [0.08, 0.04, 0.08])
  }
  inked('rod', '#3d7a4a', [-0.2, 1.02, 0.3], [0.06, 0.34, 0.06])
}

// --- The cannon fort ---

function cannon(turn) {
  within(0, 0, 0, turn, () => {
    inked('box', '#7a4a2a', [0, 0.35, 0], [0.8, 0.36, 1.2])
    for (const side of [1, -1]) for (const z of [0.4, -0.4]) inked('disc', '#4a3020', [0.47 * side, 0.3, z], [0.3, 0.09, 0.3], [0, 0, Math.PI / 2])
    inked('cone', IRON, [0, 0.72, 0.35], [0.22, 1.8, 0.22], [Math.PI / 2 - 0.12, 0, 0])
    inked('ring', IRON, [0, 0.82, 1.15], [0.24, 0.24, 0.5])
    inked('ball', IRON, [0, 0.7, -0.6], 0.24)
  })
}

function fort() {
  for (let a = -0.9; a <= 1.51; a += 0.3) {
    const x = Math.sin(a) * 3.2 - 0.6
    const z = Math.cos(a) * 3.2 - 0.6
    inked('box', STONE[Math.round(a * 10) % 3 === 0 ? 0 : 2], [x, 0.45, z], [1.05, 0.95, 0.75], [0, a, 0])
    if (Math.round(a * 10) % 6 === 0) inked('box', STONE[1], [x, 1.1, z], [0.55, 0.45, 0.75], [0, a, 0])
  }
  within(-1.2, 0, 0.6, 0.15, () => cannon(0))
  within(1, 0, -0.9, 1.25, () => cannon(0))
  for (const [x, y, z] of [[-0.1, 0.16, -0.6], [0.22, 0.16, -0.6], [0.06, 0.16, -0.32], [0.06, 0.42, -0.5]]) inked('ball', IRON, [x, y, z], 0.16)
  barrel(-0.6, 0, -1.6)
}

// --- Up the cliff: the tent, the spyglass, the stairs and torches ---

function tent() {
  inked('pyramid', '#b8433c', [0, 1.25, 0], [2.2, 2.5, 2.2], [0, Math.PI / 4, 0])
  plain('pyramid', CREAM, [0, 0.35, 0], [2.24, 0.25, 2.24], [0, Math.PI / 4, 0])
  inked('tri', '#5a1f1c', [0, 0.65, 1.15], [0.55, 1.3, 0.12], [0, 0, 0])
  inked('rod', WOOD_DARK, [0, 2.8, 0], [0.05, 0.8, 0.05])
  inked('tri', RED, [0.3, 3, 0], [0.12, 0.6, 0.04], [0, 0, -Math.PI / 2])
  inked('box', '#b07a44', [1.9, 0.3, 0.9], 0.6, [0, 0.4, 0])
  inked('box', '#c58b52', [1.6, 0.25, 1.6], 0.5, [0, 1.1, 0])
}

function spyglass() {
  for (let k = 0; k < 3; k++) {
    const angle = (k / 3) * Math.PI * 2
    strut('plain', WOOD_DARK, [Math.sin(angle) * 0.45, 0, Math.cos(angle) * 0.45], [0, 1.25, 0], 0.04)
  }
  inked('rod', '#d9a64a', [0, 1.4, 0.15], [0.07, 1, 0.07], [Math.PI / 2 - 0.2, 0, 0])
  inked('rod', '#b8843a', [0, 1.5, 0.62], [0.11, 0.5, 0.11], [Math.PI / 2 - 0.2, 0, 0])
  plain('ring', GOLD, [0, 1.47, 0.42], [0.12, 0.12, 0.4], [0.2, 0, 0])
}

/** A torch: a pole with an iron bowl and its flame. Returns where the flame is, in the cove's frame. */
function torch(x, z) {
  const y = coveGround(x, z)
  inked('rod', WOOD_DARK, [x, y + 0.75, z], [0.06, 1.5, 0.06])
  inked('cone', IRON, [x, y + 1.55, z], [0.17, 0.22, 0.17], [Math.PI, 0, 0])
  glow('cone', '#ff9a3c', [x, y + 1.82, z], [0.13, 0.4, 0.13])
  glow('cone', '#ffe27a', [x, y + 1.76, z], [0.07, 0.24, 0.07])
  return [x, y + 1.85, z]
}

/** The steps up the cliff, rope rails either side on posts, torches up them. Returns the torches' flames. */
function stairs() {
  const [from, to] = COVE.stairs
  const length = Math.hypot(to.x - from.x, to.z - from.z)
  const turn = Math.atan2(to.x - from.x, to.z - from.z)
  const along = { x: (to.x - from.x) / length, z: (to.z - from.z) / length }
  const across = { x: along.z, z: -along.x }
  const count = Math.round(length / 0.42)
  const rails = [[], []]
  for (let k = 0; k <= count; k++) {
    const t = k / count
    const x = from.x + (to.x - from.x) * t
    const z = from.z + (to.z - from.z) * t
    const y = coveGround(x, z)
    inked('box', k % 2 ? PLANK : '#b98552', [x, y + 0.06, z], [1.7, 0.16, 0.46], [0, turn, 0])
    if (k % 3 === 0) {
      ;[-1, 1].forEach((side, i) => {
        const px = x + across.x * 0.95 * side
        const pz = z + across.z * 0.95 * side
        const py = coveGround(px, pz)
        inked('rod', WOOD_DARK, [px, py + 0.5, pz], [0.07, 1, 0.07])
        rails[i].push([px, py + 0.95, pz])
      })
    }
  }
  rails.forEach((points) => points.length > 1 && tube('plain', ROPE, points, 0.035, 30))
  return [torch(from.x - across.x * 1.4, from.z - across.z * 1.4), torch(from.x + across.x * 1.45, from.z + across.z * 1.45), torch(to.x + across.x * 1.4 + along.x, to.z + across.z * 1.4 + along.z)]
}

// --- Stilt huts ---

/** A thatched hut up on a plank platform `deck` high, stilts down into the sea bed, a ladder off its front. */
function stiltHut(deck, { platform = 3, ladder = true } = {}) {
  inked('box', PLANK, [0, deck - 0.1, 0], [platform, 0.2, platform])
  for (const x of [-1, 1]) for (const z of [-1, 1]) inked('rod', WOOD_DARK, [x * (platform / 2 - 0.2), deck / 2 - 1.2, z * (platform / 2 - 0.2)], [0.11, deck + 2.4, 0.11])
  inked('box', '#c48d55', [0, deck + 0.95, -0.3], [2.2, 1.9, 2])
  for (const x of [-1.1, 1.1]) plain('box', WOOD_DARK, [x, deck + 0.95, 0.71], [0.12, 1.9, 0.08])
  inked('box', WOOD_DARK, [0.3, deck + 0.72, 0.72], [0.7, 1.4, 0.08])
  glow('box', '#ffd98a', [-0.6, deck + 1.15, 0.71], [0.45, 0.4, 0.04])
  inked('pyramid', STRAW, [0, deck + 2.6, -0.3], [2.1, 1.6, 2.1], [0, Math.PI / 4, 0])
  plain('pyramid', STRAW_DARK, [0, deck + 2.05, -0.3], [2.15, 0.35, 2.15], [0, Math.PI / 4, 0])
  if (ladder) {
    for (const side of [1, -1]) strut('plain', WOOD_DARK, [0.3 * side, deck, platform / 2], [0.3 * side, -0.6, platform / 2 + 0.5], 0.04)
    for (let k = 1; k < 4; k++) plain('box', WOOD, [0, deck - k * 0.38, platform / 2 + (k * 0.38 * 0.5) / (deck + 0.6)], [0.62, 0.05, 0.08])
  }
}

/** A straight plank walk along a terrain deck, on posts, in the cove's frame. */
function walk(deck, from, to) {
  const length = Math.hypot(to[0] - from[0], to[1] - from[1])
  const turn = Math.atan2(to[0] - from[0], to[1] - from[1])
  const count = Math.max(2, Math.round(length / 0.36))
  for (let k = 0; k < count; k++) {
    const t = (k + 0.5) / count
    inked('box', k % 2 ? PLANK : '#b98552', [from[0] + (to[0] - from[0]) * t, deck.deck - 0.08, from[1] + (to[1] - from[1]) * t], [deck.width, 0.12, length / count - 0.05], [0, turn, 0])
  }
  for (const t of [0, 0.5, 1]) {
    for (const side of [1, -1]) {
      const x = from[0] + (to[0] - from[0]) * t + Math.cos(turn) * (deck.width / 2 - 0.1) * side
      const z = from[1] + (to[1] - from[1]) * t - Math.sin(turn) * (deck.width / 2 - 0.1) * side
      plain('rod', WOOD_DARK, [x, deck.deck / 2 - 0.9, z], [0.09, deck.deck + 1.8, 0.09])
    }
  }
}

// --- The rope bridge to the treasure islet ---

function ropeBridge() {
  const deck = COVE_ROPE_BRIDGE
  // In the cove's frame it runs straight along x, from the islet to the main beach
  const from = { x: -15, z: -1.8 }
  const to = { x: -6.6, z: -1.8 }
  const length = to.x - from.x
  const count = Math.round(length / 0.42)
  for (let k = 0; k < count; k++) {
    const t = (k + 0.5) / count
    const slope = Math.atan2(deckHeight(deck, t + 0.02) - deckHeight(deck, t - 0.02), 0.04 * length)
    inked('box', k % 3 ? PLANK : '#b07a44', [from.x + length * t, deckHeight(deck, t) - 0.05, from.z], [0.32, 0.08, deck.width], [0, 0, slope])
  }
  const rails = [[], []]
  for (let k = 0; k <= 12; k++) {
    const t = k / 12
    const y = deckHeight(deck, t) + 0.95 - 0.15 * Math.sin(Math.PI * t) - 0.12 * (1 - Math.sin(Math.PI * t))
    ;[-1, 1].forEach((side, i) => {
      const point = [from.x + length * t, y, from.z + (deck.width / 2) * side]
      rails[i].push(point)
      if (k > 0 && k < 12) strut('plain', ROPE, point, [point[0], deckHeight(deck, t) - 0.02, point[2]], 0.02)
    })
  }
  rails.forEach((points) => tube('plain', ROPE, points, 0.04, 40))
  for (const x of [from.x, to.x]) {
    for (const side of [1, -1]) inked('rod', WOOD_DARK, [x, 1.05, from.z + (deck.width / 2 + 0.05) * side], [0.12, 1.9, 0.12])
  }
}

// --- The treasure islet: the chest spilling gold, the parrot on its post ---

function chest() {
  inked('box', '#8a5530', [0, 0.3, 0], [1.15, 0.6, 0.72])
  for (const x of [-0.42, 0.42]) plain('box', GOLD, [x, 0.3, 0], [0.08, 0.62, 0.74])
  plain('box', GOLD, [0, 0.42, 0.37], [0.18, 0.2, 0.04])
  // The lid flung open behind it
  within(0, 0.6, -0.36, 0, () => {
    inked('rod', '#8a5530', [0, 0.32, -0.12], [0.36, 1.15, 0.36], [0.35, 0, Math.PI / 2])
    for (const x of [-0.42, 0.42]) plain('rod', GOLD, [x, 0.32, -0.12], [0.38, 0.08, 0.38], [0.35, 0, Math.PI / 2])
  })
  // Gold heaped inside and spilt down its front onto the sand, a few gems among it
  inked('ball', GOLD, [0, 0.62, 0], [0.55, 0.22, 0.32])
  const random = seeded(31)
  for (let k = 0; k < 26; k++) {
    const angle = -1.2 + random() * 2.4
    const out = 0.45 + random() * 1.1
    plain('disc', k % 5 ? GOLD : '#f2b52a', [Math.sin(angle) * out, 0.03 + random() * 0.03, 0.2 + Math.cos(angle) * out], [0.1, 0.025, 0.1], [random() * 0.5, 0, random() * 0.5])
  }
  inked('ball', GOLD, [0.15, 0.12, 0.62], [0.42, 0.14, 0.3])
  for (const [x, y, z, color] of [[-0.2, 0.75, 0.05, '#ff4d6d'], [0.25, 0.73, -0.05, '#4dc3ff'], [0.4, 0.2, 0.75, '#7cff8a']]) plain('ball', color, [x, y, z], 0.07)
}

function parrot() {
  inked('rod', WOOD_DARK, [0, 0.8, 0], [0.08, 1.6, 0.08])
  inked('rod', WOOD, [0, 1.6, 0], [0.04, 0.5, 0.04], [0, 0, Math.PI / 2])
  within(0, 1.62, 0, 0.6, () => {
    inked('ball', '#e23b2e', [0, 0.2, 0], [0.13, 0.2, 0.12], [0.25, 0, 0])
    inked('ball', '#e23b2e', [0, 0.42, 0.05], 0.1)
    inked('cone', '#f3e3c3', [0, 0.4, 0.16], [0.04, 0.09, 0.04], [Math.PI / 2 + 0.5, 0, 0])
    plain('ball', CREAM, [0.06, 0.45, 0.1], 0.035)
    plain('ball', CREAM, [-0.06, 0.45, 0.1], 0.035)
    for (const side of [1, -1]) {
      inked('ball', '#2f6fd1', [0.11 * side, 0.18, -0.03], [0.05, 0.16, 0.1], [0.3, 0, 0.15 * side])
      plain('ball', '#ffd23f', [0.12 * side, 0.26, 0.02], [0.04, 0.07, 0.06])
    }
    inked('box', '#2f6fd1', [0, -0.08, -0.16], [0.08, 0.34, 0.04], [-0.5, 0, 0])
    inked('box', '#e23b2e', [0, -0.12, -0.2], [0.05, 0.3, 0.03], [-0.55, 0, 0])
  })
}

// --- Rocks in the sea, coral and starfish ---

const SEA_STACKS = [
  [-25.5, -7.5, 2.4, 3.2],
  [-25, 4.5, 1.5, 1.8],
  [18.5, -16, 2.2, 3],
  [20.5, 7, 1.6, 2],
  [-13.5, 10.5, 1.2, 1.3],
  [7.5, 12.5, 1, 1],
  [21.5, -4, 1.3, 1.6],
  [-8, -19, 2, 2.6],
  [3, -17.5, 1.5, 1.8],
]

function seaRocks() {
  const random = seeded(53)
  SEA_STACKS.forEach(([x, z, size, tall], k) => {
    const y = coveGround(x, z)
    rock(k, STONE[k % 3], [x, y + tall * 0.35, z], [size, tall, size], [0, random() * 6, 0])
    if (k % 2 === 0) rock(k + 1, STONE[(k + 1) % 3], [x + size * 0.9, y + tall * 0.15, z + size * 0.4], [size * 0.55, tall * 0.4, size * 0.55])
  })
  // Rocks along the cliff's seaward foot and round the treasure islet
  for (let k = 0; k < 14; k++) {
    const angle = -2.6 + k * 0.32
    const x = 11 + Math.cos(angle) * 8.2
    const z = -9 + Math.sin(angle) * 8.2
    if (z > -2) continue
    rock(k, STONE[k % 3], [x, coveGround(x, z) + 0.6, z], [1.4 + random() * 0.8, 1.6 + random(), 1.4 + random() * 0.8], [0, random() * 6, 0])
  }
  for (let k = 0; k < 7; k++) {
    const angle = 2 + k * 0.55
    const x = -19 + Math.cos(angle) * 5.6
    const z = -1 + Math.sin(angle) * 5.6
    rock(k, STONE[(k + 1) % 3], [x, coveGround(x, z) + 0.2, z], [0.6 + random() * 0.5, 0.5 + random() * 0.4, 0.6 + random() * 0.5], [0, random() * 6, 0])
  }
  // Coral on the shallow sea bed
  for (const [x, z, color] of [[-11, 9.5, '#ff7bb0'], [-9.5, 10.5, '#ff9a5a'], [5.5, 11, '#c879ff'], [9, 10.5, '#ff7bb0'], [-24, -3.5, '#ff9a5a'], [16.5, 8.5, '#c879ff']]) {
    const y = coveGround(x, z)
    if (y > -0.2 || y < -2.4) continue
    for (let k = 0; k < 4; k++) inked('ball', color, [x + Math.sin(k * 2.4) * 0.35, y + 0.2 + k * 0.08, z + Math.cos(k * 2.4) * 0.35], [0.22, 0.35, 0.22])
  }
  // Starfish on the sand
  const star = new THREE.Shape()
  for (let i = 0; i <= 10; i++) {
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2
    const r = i % 2 ? 0.14 : 0.36
    if (i === 0) star.moveTo(Math.cos(angle) * r, Math.sin(angle) * r)
    else star.lineTo(Math.cos(angle) * r, Math.sin(angle) * r)
  }
  const starfish = new THREE.ExtrudeGeometry(star, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.04, bevelSegments: 1 }).rotateX(-Math.PI / 2)
  for (const [x, z] of [[-1.5, 5.6], [4.5, 5.2], [-18, 3.6], [11, 5.8], [-5.5, 2.2]]) inked(starfish, '#ff7b6b', [x, Math.max(coveGround(x, z), 0.03) + 0.02, z], 1, [0, x, 0])
  starfish.dispose()
}

// --- The whole cove ---

/**
 * The cove, built once: `{ body, hull, glow }` geometries in its own frame (place them at SKULL_COVE
 * turned by its facing), and `lights`, the spots (in that frame) that glow at night.
 */
export function buildCove() {
  parts = { inked: [], plain: [], glow: [] }
  frame = new THREE.Matrix4()
  const lights = []

  onGround(COVE.skull, 0, skullRock)
  const skullY = coveGround(COVE.skull.x, COVE.skull.z)
  lights.push({ at: [COVE.skull.x + SKULL_LANTERN[0], skullY + SKULL_LANTERN[1], COVE.skull.z + SKULL_LANTERN[2]], color: '#ffc46b', halo: 1.6 })
  onGround(COVE.tavern, 0, tavern)
  const tavernY = coveGround(COVE.tavern.x, COVE.tavern.z)
  lights.push({ at: [COVE.tavern.x + 0.4, tavernY + 2.2, COVE.tavern.z + 2.4], color: '#ffcf6b', halo: 1.2 })
  onGround(COVE.table, 0, table)
  onGround(COVE.fort, 0, fort)
  onGround(COVE.tent, -0.5, tent)
  onGround(COVE.spyglass, 0.5, spyglass)
  for (const flame of stairs()) lights.push({ at: flame, color: '#ff9a3c', halo: 1.1 })
  // The hut out on its porch over the water, its walk back to the beach
  within(COVE.hut.x, 0, COVE.hut.z, 0, () => stiltHut(COVE_HUT_PORCH.deck, { platform: 3.1, ladder: false }))
  walk(COVE_HUT_WALK, [-3.6, 5.2], [-6.9, 5.9])
  // The treasure islet's hut, up on its stilts at the water's edge
  within(COVE.islandHut.x, 0, COVE.islandHut.z, 0.5, () => stiltHut(1.3, { platform: 2.8 }))
  ropeBridge()
  onGround(COVE.chest, 0.5, chest)
  const chestY = coveGround(COVE.chest.x, COVE.chest.z)
  lights.push({ at: [COVE.chest.x, chestY + 0.9, COVE.chest.z], color: '#ffd23f', halo: 1.4 })
  onGround(COVE.parrot, 0, parrot)
  seaRocks()
  // The dock's crates, barrels and lantern post
  barrel(-0.1, 1.05, 15.8)
  barrel(0.6, 1.05, 16.6, 0.5)
  inked('box', '#b07a44', [1.7, 1.4, 7.4], 0.7, [0, 0.2, 0])
  inked('box', '#c58b52', [1.75, 2.0, 7.4], 0.5, [0, 0.7, 0])
  inked('rod', WOOD_DARK, [2.05, 2.25, 17.2], [0.08, 2.4, 0.08])
  plain('box', WOOD_DARK, [1.75, 3.4, 17.2], [0.7, 0.07, 0.07])
  glow('box', '#ffcf6b', [1.5, 3.05, 17.2], [0.22, 0.34, 0.22])
  plain('box', IRON, [1.5, 3.26, 17.2], [0.28, 0.06, 0.28])
  lights.push({ at: [1.5, 3.05, 17.2], color: '#ffcf6b', halo: 1.1 })

  const body = mergeGeometries([...parts.inked, ...parts.plain])
  const hull = mergeGeometries(parts.inked)
  const glowing = mergeGeometries(parts.glow)
  for (const list of Object.values(parts)) list.forEach((geometry) => geometry.dispose())
  parts = null
  return { body, hull, glow: glowing, lights }
}
