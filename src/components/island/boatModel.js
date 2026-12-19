/**
 * @file components/island/boatModel.js
 * @description The rowboat built in plain three.js, so the island (Rowboat.jsx, under anyone rowing
 * and tied up by the pier) and the Closet's pictures (wearThumbs) draw the very same boat. A boat
 * from the Closet (config/islandWardrobe's `boat` slot) only paints it and adds a pennant, swan's
 * neck and wings, or a glow: every boat is the same size and rows the same.
 */

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { markMaterial } from './islanderFigure'
import { outline, toon } from './toon'

// --- Settings ---

// The hull: half an ellipsoid, its rim this high over the water (the boat's origin is the waterline,
// under the rower's seat), this wide and long (half sizes, metres)
export const RIM = 0.32
export const HALF = { x: 0.62, y: 0.42, z: 1.45 }
// Seats across the hull: the rower's at the middle, one toward each end, this high
const SEAT_Y = 0.2
const SEATS = [-0.95, 0, 0.85]
// The oars turn in oarlocks on posts over the rim, toward the stern (where the rower faces), this high
export const OARLOCK = { x: 0.6, z: -0.45, y: RIM + 0.14 }
const OAR = { inboard: 0.55, outboard: 1.75, blade: 0.5 }
// The plain rowboat everyone gets for free
export const PLAIN_BOAT = { paint: '#3f8fd1', stripe: '#ffffff', wood: '#c98a4b', rim: '#8a5a30', oar: '#d9a66a' }

// --- Shapes, shared by every boat ---

let shapes = null
const boatShapes = () => {
  if (shapes) return shapes
  // A pennant: a long thin triangle off its pole, its root at the origin
  const pennant = new THREE.Shape()
  pennant.moveTo(0, -0.13)
  pennant.lineTo(0.5, 0)
  pennant.lineTo(0, 0.13)
  pennant.closePath()
  // The swan's neck: an S from the bow up to its head
  const neck = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.28, 0.12), new THREE.Vector3(0, 0.55, 0.02), new THREE.Vector3(0, 0.78, -0.12), new THREE.Vector3(0, 0.9, 0)])
  // Narrow floorboards and the brass pins holding the benches in place.
  const floor = []
  for (let i = -2; i <= 2; i++) {
    floor.push(new THREE.BoxGeometry(0.114, 0.035, 1.65 - i * i * 0.095).translate(i * 0.124, 0.035, 0))
  }
  const pins = SEATS.flatMap((z) => [-1, 1].map((side) =>
    new THREE.CylinderGeometry(0.023, 0.023, 0.012, 8).translate(side * (halfWidthAt(SEAT_Y, z) - 0.1), SEAT_Y + 0.021, z),
  ))
  shapes = {
    floor: mergeGeometries(floor),
    pins: mergeGeometries(pins),
    hull: new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    rim: new THREE.TorusGeometry(1, 0.04, 6, 40),
    box: new THREE.BoxGeometry(1, 1, 1),
    shaft: new THREE.CylinderGeometry(0.025, 0.03, 1, 8).rotateZ(Math.PI / 2),
    pole: new THREE.CylinderGeometry(0.018, 0.022, 1, 6),
    pennant: new THREE.ShapeGeometry(pennant),
    neck: new THREE.TubeGeometry(neck, 24, 0.07, 8),
    ball: new THREE.SphereGeometry(1, 16, 12),
    beak: new THREE.ConeGeometry(0.045, 0.16, 8).rotateX(Math.PI / 2),
    badge: new THREE.PlaneGeometry(1, 1),
  }
  return shapes
}

/** A mesh with its ink outline, as one group. */
function part(geometry, color, { side, emissive, line = true } = {}) {
  const group = new THREE.Group()
  group.add(new THREE.Mesh(geometry, toon(color, { ...(side ? { side } : {}), ...(emissive ? { emissive } : {}) })))
  if (line) group.add(new THREE.Mesh(geometry, outline(color)))
  group.children[0].castShadow = true
  return group
}

/** Where a value goes on a part: position, rotation and scale in one call. */
function place(object, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1]) {
  object.position.set(...position)
  object.rotation.set(...rotation)
  object.scale.set(...scale)
  return object
}

/** How wide the hull is at height `y` and `z` along it, from the ellipsoid (for seats that span it). */
const halfWidthAt = (y, z) => HALF.x * Math.sqrt(Math.max(0, 1 - ((y - RIM) / HALF.y) ** 2 - (z / HALF.z) ** 2))

/** One oar in its oarlock: the shaft along +x (mirrored to port), handle inboard, blade out over the water. */
function buildOar(side, color) {
  const s = boatShapes()
  const length = OAR.inboard + OAR.outboard
  const pivot = new THREE.Group()
  pivot.position.set(side * OARLOCK.x, OARLOCK.y, OARLOCK.z)
  const mirror = new THREE.Group()
  mirror.scale.set(side, 1, 1)
  mirror.add(place(part(s.shaft, color), [(OAR.outboard - OAR.inboard) / 2, 0, 0], [0, 0, 0], [length, 1, 1]))
  mirror.add(place(part(s.ball, color), [OAR.outboard + OAR.blade / 2 - 0.05, 0, 0], [0, 0, 0], [OAR.blade * 0.56, 0.023, 0.093]))
  pivot.add(mirror)
  return pivot
}

// --- The boat ---

/**
 * A rowboat, its bow toward +z and its waterline at y 0, the rower's seat at the middle. `boat` is
 * a Closet boat's look (config/islandWardrobe's `boat`), or the plain one.
 * @param {{ paint?: string, stripe?: string, rim?: string, wood?: string, oar?: string, flag?: { color: string, mark?: string, ink?: string }, swan?: boolean, glow?: string }} [boat]
 * @returns {{ root: THREE.Group, oars: [THREE.Group, THREE.Group] }} `oars` port then starboard, to swing round their oarlocks
 */
export function buildBoat(boat = null) {
  const look = { ...PLAIN_BOAT, ...(boat ?? {}) }
  const s = boatShapes()
  const root = new THREE.Group()
  // Painted outside, bare wood inside, a stripe and a rim along the top
  root.add(place(part(s.hull, look.paint, { emissive: look.glow }), [0, RIM, 0], [0, 0, 0], [HALF.x, HALF.y, HALF.z]))
  root.add(place(new THREE.Mesh(s.hull, toon(look.wood, { side: THREE.BackSide })), [0, RIM, 0], [0, 0, 0], [HALF.x * 0.97, HALF.y * 0.95, HALF.z * 0.97]))
  root.add(place(new THREE.Mesh(s.rim, toon(look.stripe)), [0, RIM - 0.07, 0], [Math.PI / 2, 0, 0], [HALF.x * 0.985, HALF.z * 0.995, 0.6]))
  root.add(place(part(s.rim, look.rim), [0, RIM, 0], [Math.PI / 2, 0, 0], [HALF.x, HALF.z, 1]))
  root.add(part(s.floor, look.wood, { line: false }), part(s.pins, '#ffcf74', { line: false }))
  for (const z of SEATS) root.add(place(part(s.box, look.rim), [0, SEAT_Y, z], [0, 0, 0], [halfWidthAt(SEAT_Y, z) * 2 - 0.02, 0.04, 0.22]))
  for (const side of [-1, 1]) root.add(place(part(s.box, look.rim), [side * OARLOCK.x, (RIM + OARLOCK.y) / 2, OARLOCK.z], [0, 0, 0], [0.05, OARLOCK.y - RIM + 0.04, 0.05]))
  // A pennant on a pole at the bow, with a mark on both faces when it has one
  if (look.flag) {
    const bow = HALF.z * 0.86
    const height = 0.85
    root.add(place(part(s.pole, look.rim), [0, RIM + height / 2 - 0.05, bow], [0, 0, 0], [1, height, 1]))
    const flag = new THREE.Group()
    flag.position.set(0, RIM + height - 0.2, bow)
    // Streaming back over the boat, as if under way
    flag.rotation.y = Math.PI / 2
    flag.add(part(s.pennant, look.flag.color, { side: THREE.DoubleSide }))
    if (look.flag.mark) {
      for (const face of [1, -1]) {
        const mark = new THREE.Mesh(s.badge, markMaterial(look.flag.mark, look.flag.ink ?? '#ffffff'))
        place(mark, [0.17, 0, face * 0.004], [0, face > 0 ? 0 : Math.PI, 0], [0.2, 0.2, 1])
        flag.add(mark)
      }
    }
    root.add(flag)
  }
  // A swan: its neck and head rising from the bow, a wing folded along each side
  if (look.swan) {
    const neck = new THREE.Group()
    neck.position.set(0, RIM - 0.02, HALF.z * 0.88)
    neck.add(part(s.neck, look.paint))
    neck.add(place(part(s.ball, look.paint), [0, 0.92, 0.02], [0, 0, 0], [0.1, 0.09, 0.12]))
    neck.add(place(part(s.beak, '#ff9a2e'), [0, 0.9, 0.15]))
    for (const side of [-1, 1]) neck.add(place(new THREE.Mesh(s.ball, toon('#1d1a1f')), [side * 0.07, 0.94, 0.06], [0, 0, 0], [0.018, 0.018, 0.018]))
    root.add(neck)
    for (const side of [-1, 1]) {
      // Folded along the side, its tip raised toward the stern
      root.add(place(part(s.ball, look.paint), [side * (HALF.x + 0.03), RIM + 0.02, -0.4], [-0.22, 0, 0], [0.08, 0.16, 0.66]))
    }
  }
  const oars = [buildOar(-1, look.oar), buildOar(1, look.oar)]
  root.add(...oars)
  return { root, oars }
}
