/**
 * @file components/island/clubModel.js
 * @description The Hup Club as plain three.js: its round wooden floor with a sloping edge down to the
 * grass, the DJ booth with its turntables, mixer and laptop, two speaker stacks, the light truss
 * over the booth, four podiums with poles for the dancers, and posts round the rim strung with
 * festoon bulbs (the front left open as the way in), two fog machines at the floor's back edge, and the
 * gate where the bridge lands on the club's island, with its ticket booth. Built in the club's own frame (terrain clubAt:
 * +z its open front) at the land's real height, painted in vertex colours and merged into three
 * meshes: an inked body, its outline hull, and the neon and bulbs that glow. What moves or lights
 * up on the beat (the LED dance floor, the light beams, the sign, the dancers and the DJ) is HupClub's.
 */

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CLUB_FLOOR, CLUB_SPOTS, clubAt, clubFloorHeight, heightAt } from './terrain'

// --- Colours ---

const PLANK = '#b07a4f'
const PLANK_DARK = '#8a5a3a'
const STEP = '#a8744a'
const TRIM = '#3a2a24'
const METAL = '#2a2a33'
const SILVER = '#c9ccd4'
const CHROME = '#e8ecf2'
const SPEAKER = '#1f1f26'
const CONE = '#3b3b46'
const PODIUM = '#2b2340'
const VINYL = '#141418'
export const PINK = '#ff4fd8'
export const CYAN = '#3fe0ff'
export const WARM = '#ffd27a'

/** The land's height at a point in the club's frame. */
const ground = (x, z) => {
  const at = clubAt(x, z)
  return heightAt(at.x, at.z)
}

// --- Building blocks ---

const SHAPES = {
  box: new THREE.BoxGeometry(1, 1, 1),
  ball: new THREE.SphereGeometry(1, 14, 10),
  rod: new THREE.CylinderGeometry(1, 1, 1, 12),
  rod6: new THREE.CylinderGeometry(1, 1, 1, 6),
  disc: new THREE.CylinderGeometry(1, 1, 1, 28),
  ring: new THREE.TorusGeometry(1, 0.08, 6, 28),
  cone: new THREE.ConeGeometry(1, 1, 12),
}

/** The parts collected while building: inked (outlined), plain (no outline) and glowing. */
let parts = null

/** A geometry painted one colour, placed by `matrix`, ready to merge. */
function paint(geometry, color, matrix) {
  const placed = (geometry.index ? geometry.toNonIndexed() : geometry.clone()).applyMatrix4(matrix)
  for (const name of Object.keys(placed.attributes)) if (name !== 'position' && name !== 'normal') placed.deleteAttribute(name)
  const colors = new Float32Array(placed.attributes.position.count * 3)
  const c = new THREE.Color(color)
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i)
  placed.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return placed
}

/** Adds one shape to a list ('inked', 'plain' or 'glow'), placed, sized and turned. */
function add(list, shape, color, position, scale = 1, rotation = [0, 0, 0]) {
  const geometry = typeof shape === 'string' ? SHAPES[shape] : shape
  const size = Array.isArray(scale) ? scale : [scale, scale, scale]
  const matrix = new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...size))
  parts[list].push(paint(geometry, color, matrix))
}

const inked = (...args) => add('inked', ...args)
const plain = (...args) => add('plain', ...args)
const glow = (...args) => add('glow', ...args)

/** A rod `radius` thick from point a to point b (arrays). */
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

// --- The floor ---

/** The round deck, its dark rim, and the sloping edge from it down to the grass all the way round. */
function floor(top) {
  const { r, ramp } = CLUB_FLOOR
  inked('disc', PLANK, [0, top - 0.15, 0], [r, 0.3, r])
  // Plank seams across it, and the rim
  for (let k = -6; k <= 6; k++) {
    const x = k * 1.1
    const half = Math.sqrt(Math.max(0, r * r - x * x)) - 0.1
    if (half > 0.2) plain('box', PLANK_DARK, [x, top + 0.004, 0], [0.04, 0.01, half * 2])
  }
  inked('ring', TRIM, [0, top, 0], [r, r, 1.4], [Math.PI / 2, 0, 0])
  // The edge: steps of slope from the deck's rim down to just under the grass, following the land,
  // in two shades of wood so they read as steps
  const segments = 64
  const bands = 4
  const shades = [[], []]
  const corner = (k, band) => {
    const angle = (k / segments) * Math.PI * 2
    const radius = r + (ramp * band) / bands
    const x = Math.sin(angle) * radius
    const z = Math.cos(angle) * radius
    const land = ground(Math.sin(angle) * (r + ramp), Math.cos(angle) * (r + ramp)) - 0.04
    return [x, top + (land - top) * (band / bands), z]
  }
  for (let band = 0; band < bands; band++) {
    for (let k = 0; k < segments; k++) {
      const a = corner(k, band)
      const b = corner(k + 1, band)
      const c = corner(k, band + 1)
      const d = corner(k + 1, band + 1)
      shades[band % 2].push(...a, ...c, ...b, ...b, ...c, ...d)
    }
  }
  shades.forEach((positions, k) => {
    const edge = new THREE.BufferGeometry()
    edge.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    edge.computeVertexNormals()
    plain(edge, k ? PLANK_DARK : STEP, [0, 0, 0])
  })
}

/** The dark frame round the LED dance floor (HupClub draws the floor's lights). */
export const DANCE_FLOOR = { x: 0, z: 0.4, size: 6.6 }

function danceFloorFrame(top) {
  const { x, z, size } = DANCE_FLOOR
  const half = size / 2
  for (const side of [-1, 1]) {
    inked('box', METAL, [x + side * (half + 0.08), top + 0.04, z], [0.16, 0.08, size + 0.32])
    inked('box', METAL, [x, top + 0.04, z + side * (half + 0.08)], [size, 0.08, 0.16])
  }
}

// --- The DJ's corner ---

function booth(top) {
  const { x, z } = CLUB_SPOTS.dj
  const y = top
  // The table, and its front lit in a neon stripe
  inked('box', METAL, [x, y + 0.52, z], [2.6, 1.04, 0.8])
  glow('box', PINK, [x, y + 0.78, z + 0.41], [2.4, 0.06, 0.02])
  glow('box', CYAN, [x, y + 0.3, z + 0.41], [2.4, 0.04, 0.02])
  // Two turntables either side of the mixer, and a laptop on its stand
  for (const side of [-1, 1]) {
    inked('box', SPEAKER, [x + side * 0.72, y + 1.08, z], [0.62, 0.08, 0.5])
    plain('disc', VINYL, [x + side * 0.72, y + 1.13, z], [0.21, 0.02, 0.21])
    plain('disc', PINK, [x + side * 0.72, y + 1.145, z], [0.06, 0.01, 0.06])
    plain('box', SILVER, [x + side * 0.72 + 0.22, y + 1.14, z - 0.12], [0.03, 0.02, 0.24], [0, 0.4, 0])
  }
  inked('box', CONE, [x, y + 1.09, z], [0.42, 0.1, 0.46])
  for (let k = -1; k <= 1; k++) glow('box', k ? CYAN : PINK, [x + k * 0.1, y + 1.15, z + 0.05], [0.03, 0.01, 0.16])
  inked('box', SILVER, [x + 0.15, y + 1.2, z - 0.26], [0.36, 0.015, 0.25], [-0.3, 0, 0])
  inked('box', SILVER, [x + 0.15, y + 1.32, z - 0.4], [0.36, 0.25, 0.015], [-0.2, 0, 0])
}

/** The bar: a counter lit along its front, glasses on top, a back shelf of glowing bottles. */
function bar(top) {
  const { x, z, length } = CLUB_SPOTS.bar
  const y = top
  inked('box', PODIUM, [x, y + 0.53, z], [0.62, 1.06, length])
  inked('box', PLANK_DARK, [x + 0.04, y + 1.09, z], [0.78, 0.07, length + 0.14])
  glow('box', PINK, [x + 0.315, y + 0.85, z], [0.02, 0.05, length - 0.1])
  glow('box', CYAN, [x + 0.315, y + 0.25, z], [0.02, 0.04, length - 0.1])
  // A few glasses on the counter
  const glasses = [PINK, WARM, CYAN, '#5be38a']
  glasses.forEach((color, i) => {
    const at = z - length / 2 + 0.4 + i * ((length - 0.8) / 3)
    plain('rod', CHROME, [x + 0.16, y + 1.17, at], [0.035, 0.09, 0.035])
    glow('rod', color, [x + 0.16, y + 1.2, at], [0.032, 0.045, 0.032])
  })
  // The back shelf, two boards of bottles
  const back = x - 0.62
  inked('box', TRIM, [back, y + 1.25, z], [0.3, 2.5, length])
  for (const [lift, row] of [
    [1.25, 0],
    [1.85, 1],
  ]) {
    inked('box', PLANK, [back + 0.12, y + lift, z], [0.32, 0.05, length - 0.1])
    for (let i = 0; i < 7; i++) {
      const color = [PINK, CYAN, WARM, '#5be38a', '#a8b8ff', '#ff9a3c', '#ff4fd8'][(i + row * 3) % 7]
      const at = z - length / 2 + 0.25 + i * ((length - 0.5) / 6)
      glow('rod', color, [back + 0.12, y + lift + 0.15, at], [0.045, 0.24, 0.045])
      plain('rod', TRIM, [back + 0.12, y + lift + 0.32, at], [0.018, 0.1, 0.018])
    }
  }
}

function speakers(top) {
  for (const { x, z } of CLUB_SPOTS.speakers) {
    for (const [lift, height] of [
      [0, 0.95],
      [0.95, 0.7],
    ]) {
      inked('box', SPEAKER, [x, top + lift + height / 2, z], [1, height, 0.8])
    }
    // The woofers below, a mid cone and a tweeter up top, all facing the floor
    for (const [lift, size] of [
      [0.47, 0.34],
      [1.3, 0.22],
      [1.56, 0.07],
    ]) {
      plain('disc', CONE, [x, top + lift, z + 0.4], [size, 0.03, size], [Math.PI / 2, 0, 0])
      plain('disc', SILVER, [x, top + lift, z + 0.415], [size * 0.3, 0.02, size * 0.3], [Math.PI / 2, 0, 0])
    }
  }
}

/** A square truss of four rods braced in zigzags, from a to b (arrays), `width` across. */
function trussRun(a, b, width) {
  const from = new THREE.Vector3(...a)
  const to = new THREE.Vector3(...b)
  const along = to.clone().sub(from)
  const length = along.length()
  along.normalize()
  const helper = Math.abs(along.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)
  const u = new THREE.Vector3().crossVectors(along, helper).normalize().multiplyScalar(width / 2)
  const v = new THREE.Vector3().crossVectors(along, u).normalize().multiplyScalar(width / 2)
  const corners = [u.clone().add(v), u.clone().sub(v), u.clone().negate().sub(v), u.clone().negate().add(v)]
  for (const corner of corners) strut('inked', SILVER, from.clone().add(corner).toArray(), to.clone().add(corner).toArray(), 0.03)
  const rungs = Math.max(2, Math.round(length / 0.45))
  for (let k = 0; k < rungs; k++) {
    for (let f = 0; f < 4; f++) {
      const c0 = corners[f]
      const c1 = corners[(f + 1) % 4]
      const p0 = from.clone().addScaledVector(along, (k / rungs) * length).add(k % 2 ? c0 : c1)
      const p1 = from.clone().addScaledVector(along, ((k + 1) / rungs) * length).add(k % 2 ? c1 : c0)
      strut('plain', SILVER, p0.toArray(), p1.toArray(), 0.015)
    }
  }
}

/** How high over the floor the truss's beam runs. */
export const TRUSS_HEIGHT = 4.8

function truss(top) {
  const [left, right] = CLUB_SPOTS.truss
  for (const { x, z } of CLUB_SPOTS.truss) {
    inked('box', METAL, [x, top + 0.06, z], [0.7, 0.12, 0.7])
    trussRun([x, top + 0.1, z], [x, top + TRUSS_HEIGHT + 0.2, z], 0.3)
  }
  trussRun([left.x - 0.15, top + TRUSS_HEIGHT, left.z], [right.x + 0.15, top + TRUSS_HEIGHT, right.z], 0.3)
}

// --- The dancers' podiums ---

/** How high a podium's top stands over the floor, and how tall its pole. */
export const PODIUM_HEIGHT = 0.9
export const POLE_HEIGHT = 3.4

function podiums(top) {
  CLUB_SPOTS.podiums.forEach(({ x, z }, k) => {
    inked('disc', PODIUM, [x, top + PODIUM_HEIGHT / 2, z], [0.72, PODIUM_HEIGHT, 0.72])
    glow('ring', k % 2 ? CYAN : PINK, [x, top + PODIUM_HEIGHT, z], [0.72, 0.72, 0.5], [Math.PI / 2, 0, 0])
    glow('ring', k % 2 ? PINK : CYAN, [x, top + 0.12, z], [0.74, 0.74, 0.5], [Math.PI / 2, 0, 0])
    strut('inked', CHROME, [x, top + PODIUM_HEIGHT, z], [x, top + PODIUM_HEIGHT + POLE_HEIGHT, z], 0.035)
    inked('disc', METAL, [x, top + PODIUM_HEIGHT + POLE_HEIGHT, z], [0.16, 0.08, 0.16])
  })
}

// --- The fog machines ---

/** How high over the floor the fog machines' nozzles blow from. */
export const STEAM_NOZZLE = 0.26

/** Each a squat black box on its feet, a nozzle pointing out across the floor (+z), a lit dial on top. */
function steamMachines(top) {
  for (const { x, z } of CLUB_SPOTS.steam) {
    inked('box', SPEAKER, [x, top + STEAM_NOZZLE, z], [0.5, 0.34, 0.62])
    for (const side of [-1, 1]) for (const end of [-1, 1]) plain('box', METAL, [x + side * 0.2, top + 0.04, z + end * 0.24], [0.06, 0.08, 0.06])
    inked('rod', SILVER, [x, top + STEAM_NOZZLE, z + 0.38], [0.07, 0.16, 0.07], [Math.PI / 2, 0, 0])
    plain('disc', VINYL, [x, top + STEAM_NOZZLE, z + 0.465], [0.045, 0.01, 0.045], [Math.PI / 2, 0, 0])
    plain('box', METAL, [x, top + STEAM_NOZZLE + 0.23, z - 0.05], [0.04, 0.12, 0.04])
    inked('box', METAL, [x, top + STEAM_NOZZLE + 0.3, z - 0.05], [0.42, 0.04, 0.08])
    glow('box', x < 0 ? PINK : CYAN, [x - 0.1, top + STEAM_NOZZLE + 0.175, z + 0.1], [0.08, 0.01, 0.08])
  }
}

// --- The gate ---

/** How tall the gate's posts stand, and where its barrier arm pivots (on the left post). */
export const GATE_HEIGHT = 3.4
export const BARRIER = { x: -CLUB_SPOTS.gate.half + 0.25, y: 1.05, z: CLUB_SPOTS.gate.z + 0.3, length: 3 }

/**
 * Where the bridge lands: two posts lit in neon either side of the way in, a beam over it (the
 * sign on it is HupClub's), the barrier's stand, and the ticket booth on the left with its counter
 * and a short rope line leading to it.
 */
function gate(lights) {
  const { z, half, booth } = CLUB_SPOTS.gate
  const base = (x, at) => ground(x, at)
  for (const side of [-1, 1]) {
    const x = side * half
    const y = base(x, z)
    inked('box', PODIUM, [x, y + GATE_HEIGHT / 2, z], [0.42, GATE_HEIGHT, 0.42])
    glow('box', side < 0 ? PINK : CYAN, [x, y + GATE_HEIGHT / 2, z + 0.22], [0.08, GATE_HEIGHT - 0.4, 0.02])
    inked('box', METAL, [x, y + 0.1, z], [0.6, 0.2, 0.6])
    lights.push({ at: [x, y + 2.4, z + 0.5], color: side < 0 ? PINK : CYAN, halo: 0 })
  }
  const top = base(0, z) + GATE_HEIGHT
  inked('box', PODIUM, [0, top + 0.1, z], [half * 2 + 0.6, 0.3, 0.5])
  // The barrier's post, its arm drawn by HupClub so it can swing
  inked('rod', SILVER, [BARRIER.x, base(BARRIER.x, BARRIER.z) + BARRIER.y / 2, BARRIER.z], [0.09, BARRIER.y, 0.09])
  inked('box', METAL, [BARRIER.x, base(BARRIER.x, BARRIER.z) + BARRIER.y, BARRIER.z], [0.26, 0.2, 0.26])

  // The ticket booth: a little kiosk with a window and a counter facing the bridge, under a flat roof
  const by = base(booth.x, booth.z)
  inked('box', PODIUM, [booth.x, by + 1.1, booth.z], [1.7, 2.2, 1.5])
  plain('box', VINYL, [booth.x, by + 1.35, booth.z + 0.76], [1.2, 0.8, 0.02])
  inked('box', PLANK, [booth.x, by + 0.95, booth.z + 0.88], [1.4, 0.08, 0.3])
  inked('box', METAL, [booth.x, by + 2.28, booth.z + 0.1], [2, 0.16, 1.9])
  glow('box', WARM, [booth.x, by + 1.75, booth.z + 0.77], [1.2, 0.04, 0.02])
  lights.push({ at: [booth.x, by + 1.6, booth.z + 1.2], color: WARM, halo: 0 })
  // Chrome stanchions with a red rope, from the booth's front out toward the bridge
  const posts = [
    [booth.x + 0.7, booth.z + 1.4],
    [booth.x + 0.7, booth.z + 2.6],
    [booth.x - 0.4, booth.z + 2.6],
  ]
  for (const [x, at] of posts) {
    const y = base(x, at)
    inked('rod', CHROME, [x, y + 0.5, at], [0.035, 1, 0.035])
    inked('disc', CHROME, [x, y + 0.02, at], [0.16, 0.04, 0.16])
    inked('ball', CHROME, [x, y + 1.02, at], 0.05)
  }
  for (let k = 0; k < posts.length - 1; k++) {
    const [x0, z0] = posts[k]
    const [x1, z1] = posts[k + 1]
    const y0 = base(x0, z0) + 0.95
    const y1 = base(x1, z1) + 0.95
    const points = [0, 0.25, 0.5, 0.75, 1].map((t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - Math.sin(Math.PI * t) * 0.16, z0 + (z1 - z0) * t])
    for (let i = 0; i < points.length - 1; i++) strut('inked', '#c8283c', points[i], points[i + 1], 0.025)
  }
}

// --- Round the rim: posts strung with festoon bulbs ---

// Where the posts stand, turned from the open front (0) round by the back (180°); the front is the way in.
// None stands right behind the booth, where it would block the DJ's own view of themselves.
const POSTS = [62, 100, 140, 220, 260, 298].map((degrees) => (degrees * Math.PI) / 180)
const POST_RADIUS = 7.2
const POST_HEIGHT = 3.2

function festoons(top, lights) {
  const at = (angle) => [Math.sin(angle) * POST_RADIUS, Math.cos(angle) * POST_RADIUS]
  for (const angle of POSTS) {
    const [x, z] = at(angle)
    inked('rod', TRIM, [x, top + POST_HEIGHT / 2, z], [0.07, POST_HEIGHT, 0.07])
    inked('ball', TRIM, [x, top + POST_HEIGHT + 0.05, z], 0.09)
  }
  for (let k = 0; k < POSTS.length - 1; k++) {
    const [x0, z0] = at(POSTS[k])
    const [x1, z1] = at(POSTS[k + 1])
    // No string across the back, behind the booth
    if (POSTS[k + 1] - POSTS[k] > Math.PI / 3) continue
    const span = Math.hypot(x1 - x0, z1 - z0)
    const points = []
    const bulbs = Math.round(span / 0.75)
    for (let i = 0; i <= bulbs; i++) {
      const t = i / bulbs
      const y = top + POST_HEIGHT - 0.1 - Math.sin(Math.PI * t) * 0.55
      points.push([x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t])
    }
    for (let i = 0; i < points.length - 1; i++) strut('plain', TRIM, points[i], points[i + 1], 0.012)
    points.slice(1, -1).forEach(([x, y, z], i) => glow('ball', i % 3 === 0 ? PINK : i % 3 === 1 ? WARM : CYAN, [x, y - 0.09, z], [0.06, 0.08, 0.06]))
    const [mx, my, mz] = points[Math.floor(points.length / 2)]
    if (k % 2 === 0) lights.push({ at: [mx, my - 0.2, mz], color: WARM, halo: 0 })
  }
}

/**
 * Builds the club in its own frame. `top` is the floor's height; `lights` are where the pooled
 * glow lights may sit ({ at, color, halo }).
 * @returns {{ body: THREE.BufferGeometry, hull: THREE.BufferGeometry, glow: THREE.BufferGeometry, lights: { at: number[], color: string, halo: number }[], top: number }}
 */
export function buildClub() {
  parts = { inked: [], plain: [], glow: [] }
  const top = clubFloorHeight()
  const lights = []
  floor(top)
  danceFloorFrame(top)
  booth(top)
  lights.push({ at: [CLUB_SPOTS.dj.x, top + 1.4, CLUB_SPOTS.dj.z + 0.8], color: PINK, halo: 0 })
  speakers(top)
  truss(top)
  podiums(top)
  CLUB_SPOTS.podiums.forEach(({ x, z }, k) => lights.push({ at: [x, top + PODIUM_HEIGHT + 0.3, z], color: k % 2 ? CYAN : PINK, halo: 0 }))
  festoons(top, lights)
  steamMachines(top)
  bar(top)
  lights.push({ at: [CLUB_SPOTS.bar.x + 0.6, top + 1.6, CLUB_SPOTS.bar.z], color: WARM, halo: 0 })
  gate(lights)

  const body = mergeGeometries([...parts.inked, ...parts.plain])
  const hull = mergeGeometries(parts.inked)
  const glowing = mergeGeometries(parts.glow)
  for (const list of Object.values(parts)) list.forEach((geometry) => geometry.dispose())
  parts = null
  return { body, hull, glow: glowing, lights, top }
}
