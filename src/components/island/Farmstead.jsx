'use client'

/**
 * @file components/island/Farmstead.jsx
 * @description A little farm in the meadow, in the island's toon look: a coop with a chicken yard
 * (hens that stop to peck, a rooster that crows, chicks trailing their mother, nests, a trough and
 * a picket fence) and a vegetable garden worked by a farmer with a hoe, watched by a scarecrow.
 * Each model is many small shapes merged into one mesh painted in vertex colours, with an ink
 * hull built from its larger shapes, so the whole farm draws in a few dozen calls.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { heightAt } from './terrain'
import { outline, toon } from './toon'

// --- Building models ---

const SHAPES = {
  ball: new THREE.SphereGeometry(1, 16, 12),
  cone: new THREE.ConeGeometry(1, 1, 10),
  rod: new THREE.CylinderGeometry(1, 1, 1, 10),
  box: new THREE.BoxGeometry(1, 1, 1),
  pyramid: new THREE.ConeGeometry(1, 1, 4),
}
const UP = new THREE.Vector3(0, 1, 0)

/**
 * One shape placed, sized and turned, painted into vertex colours. `rotation` is Euler angles
 * or a quaternion.
 */
function piece(shape, color, position = [0, 0, 0], scale = 1, rotation = [0, 0, 0]) {
  const geometry = SHAPES[shape].clone()
  const size = Array.isArray(scale) ? scale : [scale, scale, scale]
  const turn = rotation.isQuaternion ? rotation : new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation))
  geometry.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...position), turn, new THREE.Vector3(...size)))
  const paint = new THREE.Color(color)
  const colors = new Float32Array(geometry.attributes.position.count * 3)
  for (let i = 0; i < colors.length; i += 3) paint.toArray(colors, i)
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geometry
}

/** A stretched ball from `a` to `b`, for limbs. */
function limb(color, a, b, radius) {
  const from = new THREE.Vector3(...a)
  const to = new THREE.Vector3(...b)
  const direction = to.clone().sub(from)
  const length = direction.length()
  return piece('ball', color, from.add(to).multiplyScalar(0.5).toArray(), [radius, length / 2 + radius * 0.4, radius], new THREE.Quaternion().setFromUnitVectors(UP, direction.normalize()))
}

/** Merges pieces into one painted mesh; the `inked` ones also make its outline hull. */
function model(inked, plain = []) {
  return { body: mergeGeometries([...inked, ...plain]), hull: inked.length ? mergeGeometries(inked) : null }
}

const disposeModel = (built) => {
  built.body.dispose()
  built.hull?.dispose()
}

function Model({ built, ink, cast = true }) {
  return (
    <>
      <mesh geometry={built.body} material={toon('#ffffff', { vertexColors: true })} castShadow={cast} receiveShadow />
      {built.hull && <mesh geometry={built.hull} material={outline(ink)} />}
    </>
  )
}

const worldXZ = (farm, x, z) => ({
  x: farm.x + x * Math.cos(farm.turn) + z * Math.sin(farm.turn),
  z: farm.z - x * Math.sin(farm.turn) + z * Math.cos(farm.turn),
})
const groundAt = (farm, x, z) => {
  const world = worldXZ(farm, x, z)
  return heightAt(world.x, world.z) - farm.y
}

// --- Chickens ---

const BIRDS = [
  { color: '#fff3d4' },
  { color: '#d7aa70' },
  { color: '#f4efe2' },
  { color: '#c8874b', speckles: '#fff1d6' },
  { color: '#3a343c', speckles: '#8a8392' },
  { color: '#b96736', rooster: true },
]
const COMB = '#d94a3c'
const BEAK = '#f2a93b'
const EYE = '#211d22'

const chickenModels = new Map()
/** A hen or the rooster, in three parts: body (wings, tail), head (pecks and crows) and a leg. */
function chickenModel(index) {
  if (chickenModels.has(index)) return chickenModels.get(index)
  const { color, speckles, rooster } = BIRDS[index]
  const wing = new THREE.Color(color).multiplyScalar(0.85).getStyle()
  const tip = new THREE.Color(color).multiplyScalar(0.65).getStyle()
  const bodySize = rooster ? [0.32, 0.29, 0.42] : [0.3, 0.27, 0.38]

  const bodyInked = [
    piece('ball', color, [0, 0.04, 0], bodySize),
    piece('ball', color, [0, 0.1, 0.2], [0.22, 0.23, 0.2]),
    ...[-1, 1].flatMap((side) => [
      piece('ball', wing, [side * 0.255, 0.06, -0.03], [0.07, 0.17, 0.27], [0.18, 0, 0]),
      piece('ball', color, [side * 0.1, -0.17, 0], [0.09, 0.08, 0.1]),
    ]),
  ]
  if (rooster) {
    // Long glossy sickle feathers arching back, and a golden ruff of hackles round the neck
    ;['#2f4f7a', '#1f6b5a', '#3d6c9c', '#d09b42', '#2f4f7a'].forEach((feather, k) => {
      bodyInked.push(piece('ball', feather, [(k - 2) * 0.06, 0.36, -0.4], [0.06, 0.3, 0.1], [-0.75 - Math.abs(k - 2) * 0.08, 0, (k - 2) * 0.22]))
    })
    bodyInked.push(piece('ball', '#e0a040', [0, 0.22, 0.2], [0.2, 0.2, 0.18]))
  } else {
    for (let k = 0; k < 3; k++) bodyInked.push(piece('ball', color, [(k - 1) * 0.07, 0.27, -0.32], [0.07, 0.17, 0.11], [-0.5, 0, (k - 1) * 0.35]))
  }
  const bodyPlain = [-1, 1].map((side) => piece('ball', tip, [side * 0.27, 0, -0.24], [0.05, 0.09, 0.12]))
  if (speckles) {
    // Speckles over the back and flanks, sitting on the body's surface
    for (let k = 0; k < 14; k++) {
      const y = 0.9 - (k / 13) * 1.1
      const around = k * 2.39996
      const ring = Math.sqrt(Math.max(0, 1 - y * y))
      const d = new THREE.Vector3(Math.cos(around) * ring, y, Math.sin(around) * ring)
      if (d.z > 0.55) continue
      bodyPlain.push(piece('ball', speckles, [d.x * bodySize[0], 0.04 + d.y * bodySize[1], d.z * bodySize[2]], [0.04, 0.03, 0.04]))
    }
  }

  // The head hangs from a neck pivot; the eyes sit on its surface, the comb along the crown
  const headInked = [
    piece('ball', color, [0, 0.12, 0.06], [0.18, 0.2, 0.19]),
    piece('cone', BEAK, [0, 0.1, 0.27], [0.05, 0.12, 0.045], [Math.PI / 2, 0, 0]),
  ]
  const comb = rooster
    ? [[0, 0.36, 0.14], [0, 0.39, 0.07], [0, 0.39, -0.01], [0, 0.36, -0.08]].map((at) => piece('ball', COMB, at, [0.045, 0.085, 0.055]))
    : [[0, 0.33, 0.12], [0, 0.345, 0.05], [0, 0.33, -0.02]].map((at) => piece('ball', COMB, at, [0.03, 0.05, 0.04]))
  const wattle = rooster
    ? [-1, 1].map((side) => piece('ball', COMB, [side * 0.025, 0, 0.22], [0.035, 0.07, 0.035]))
    : [piece('ball', COMB, [0, 0.02, 0.22], [0.03, 0.05, 0.03])]
  const eyes = [-1, 1].flatMap((side) => [
    piece('ball', EYE, [side * 0.127, 0.166, 0.187], [0.03, 0.035, 0.022]),
    piece('ball', '#ffffff', [side * 0.136, 0.18, 0.198], 0.011),
  ])

  // A leg from the hip down, three toes forward and one back
  const legParts = [
    piece('rod', BEAK, [0, -0.135, 0], [0.022, 0.27, 0.022]),
    ...[-0.45, 0, 0.45].map((a) => piece('box', BEAK, [Math.sin(a) * 0.06, -0.265, Math.cos(a) * 0.06], [0.022, 0.016, 0.12], [0, a, 0])),
    piece('box', BEAK, [0, -0.265, -0.04], [0.02, 0.016, 0.07]),
  ]

  const built = { body: model(bodyInked, bodyPlain), head: model(headInked, [...comb, ...wattle, ...eyes]), leg: model([], legParts), ink: color }
  chickenModels.set(index, built)
  return built
}

/** Where a walking bird is: round the yard, slowing to a stop now and then to peck. */
function yardPath(index, t) {
  const phase = index * 1.71
  const radius = 2.4 + (index % 3) * 0.55
  const time = t * 0.52 + phase
  const angle = 0.37 * (time - Math.sin(time * 0.8) / 0.8)
  return {
    x: Math.cos(angle) * radius,
    z: 2.4 + Math.sin(angle) * radius * 0.64,
    heading: Math.atan2(-Math.sin(angle), 0.64 * Math.cos(angle)),
    // 0 while it stands and pecks, up to 1 at a trot
    speed: Math.min(1, 1 - Math.cos(time * 0.8)),
    peck: THREE.MathUtils.smoothstep(Math.cos(time * 0.8), 0.7, 1),
    time,
  }
}

/** The fixed spot where a sitting hen broods (on the circle she would otherwise walk). */
function nestSpot(index) {
  const phase = index * 1.71
  const radius = 2.4 + (index % 3) * 0.55
  return { x: Math.cos(phase) * radius, z: 2.4 + Math.sin(phase) * radius * 0.64, heading: phase }
}

function Chicken({ farm, index, sitting = false }) {
  const root = useRef(null)
  const body = useRef(null)
  const head = useRef(null)
  const legs = useRef([])
  const built = chickenModel(index)
  const rooster = BIRDS[index].rooster
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (sitting) {
      const nest = nestSpot(index)
      root.current.position.set(nest.x, groundAt(farm, nest.x, nest.z), nest.z)
      root.current.rotation.y = nest.heading
      // Settled in the straw, breathing, looking about
      body.current.position.y = 0.25
      body.current.scale.setScalar(1 + Math.sin(t * 1.6 + index) * 0.015)
      head.current.rotation.set(0, Math.sin(t * 0.6 + index) * 0.6, 0)
      return
    }
    const { x, z, heading, speed, peck, time } = yardPath(index, t)
    root.current.position.set(x, groundAt(farm, x, z), z)
    root.current.rotation.y = heading
    const step = time * 9
    body.current.position.y = 0.4 + Math.abs(Math.sin(step)) * 0.04 * speed
    body.current.rotation.set(peck * 0.3, 0, Math.sin(step) * 0.05 * speed)
    // Heads bob forward and back on the walk; when stopped, quick pecks at the ground
    head.current.position.z = 0.24 + Math.sin(step * 2) * 0.025 * speed
    let pitch = peck * (0.55 + 0.5 * Math.max(0, Math.sin(t * 11)))
    // The rooster throws his head back to crow every so often
    if (rooster) pitch -= THREE.MathUtils.smoothstep(Math.sin(t * 0.21), 0.96, 1) * 0.8
    head.current.rotation.x = pitch
    legs.current.forEach((leg, i) => {
      leg.rotation.x = Math.sin(step + i * Math.PI) * 0.6 * speed
    })
  })
  return (
    <group ref={root} scale={0.8}>
      <group ref={body} position-y={0.4}>
        <Model built={built.body} ink={built.ink} />
        <group ref={head} position={[0, 0.2, 0.24]}>
          <Model built={built.head} ink={built.ink} />
        </group>
      </group>
      {!sitting && [-1, 1].map((side, i) => (
        <group key={side} ref={(leg) => { legs.current[i] = leg }} position={[side * 0.09, 0.27, 0]}>
          <Model built={built.leg} cast={false} />
        </group>
      ))}
    </group>
  )
}

let chickModel = null
const CHICK = '#ffd95a'
function Chick({ farm, k }) {
  const root = useRef(null)
  chickModel ??= model(
    [
      piece('ball', CHICK, [0, 0.11, 0], [0.12, 0.105, 0.135]),
      piece('ball', CHICK, [0, 0.22, 0.08], 0.085),
      ...[-1, 1].map((side) => piece('ball', '#f6c94a', [side * 0.11, 0.12, -0.01], [0.03, 0.06, 0.08])),
    ],
    [
      piece('cone', '#f29a2e', [0, 0.21, 0.17], [0.025, 0.05, 0.02], [Math.PI / 2, 0, 0]),
      ...[-1, 1].flatMap((side) => [
        piece('ball', EYE, [side * 0.059, 0.236, 0.139], 0.016),
        piece('rod', '#f29a2e', [side * 0.04, 0.02, 0], [0.01, 0.04, 0.01]),
      ]),
    ],
  )
  useFrame(({ clock }) => {
    // Trailing their mother (hen 0) a little behind each other, hopping to keep up
    const { x, z, heading, speed, time } = yardPath(0, clock.elapsedTime - 0.9 * (k + 1))
    const aside = (k % 2 ? 0.22 : -0.18) * (1 + k * 0.2)
    const px = x + Math.cos(heading) * aside
    const pz = z - Math.sin(heading) * aside
    root.current.position.set(px, groundAt(farm, px, pz) + Math.abs(Math.sin(time * 14 + k)) * 0.05 * Math.max(0.3, speed), pz)
    root.current.rotation.y = heading + Math.sin(time * 3 + k) * 0.3
  })
  return (
    <group ref={root}>
      <Model built={chickModel} ink={CHICK} />
    </group>
  )
}

// --- Coop and yard ---

const WOOD = '#c9935c'
let coopModel = null
/** The hen house: plank walls, a hipped roof, window boxes, a slatted ramp and an egg sign. */
function coop() {
  if (coopModel) return coopModel
  const inked = [
    piece('box', '#f4dfb6', [0, 1, 0], [4.2, 2, 3.4]),
    piece('box', '#9d6a41', [0, 0.12, 0], [4.34, 0.16, 3.52]),
    piece('pyramid', '#ce7652', [0, 2.38, 0], [3.1, 1.15, 3.1], [0, Math.PI / 4, 0]),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => piece('box', WOOD, [sx * 2.1, 1, sz * 1.7], [0.18, 2, 0.18]))),
    piece('box', '#704930', [0, 0.62, 1.72], [0.8, 0.82, 0.08]),
    piece('box', '#bb8652', [0, 0.13, 2.32], [0.8, 0.06, 1.25], [0.17, 0, 0]),
    piece('box', '#f6e5c4', [0, 2.62, 1.6], [1.2, 0.52, 0.08], [-0.15, 0, 0]),
  ]
  const plain = [
    piece('box', '#e9c78e', [0, 1.07, 1.76], [1, 0.1, 0.1]),
    piece('ball', '#fff5d8', [0, 2.62, 1.67], [0.11, 0.15, 0.03], [-0.15, 0, 0]),
    // Slats up the ramp so the hens get a grip
    ...[-0.45, -0.22, 0, 0.22, 0.45].map((s) => piece('box', '#8f6440', [0, 0.17 - s * 0.17, 2.32 + s], [0.76, 0.03, 0.05], [0.17, 0, 0])),
    // Planks along the side walls
    ...[-1, 1].flatMap((side) => [0.5, 0.9, 1.3, 1.7].map((y) => piece('box', '#e2c999', [side * 2.105, y, 0], [0.02, 0.03, 3.2]))),
  ]
  for (const side of [-1, 1]) {
    inked.push(piece('box', '#704930', [side * 1.43, 1.22, 1.76], [0.72, 0.52, 0.08]))
    inked.push(piece('box', '#c96a4a', [side * 1.43, 0.9, 1.86], [0.7, 0.14, 0.16]))
    plain.push(piece('box', '#b9e6d0', [side * 1.43, 1.22, 1.81], [0.58, 0.38, 0.04]))
    plain.push(piece('box', '#f4dfb6', [side * 1.43, 1.22, 1.84], [0.06, 0.4, 0.03]))
    ;['#ff9cc2', '#ffd84a', '#ff7b6b', '#ffffff'].forEach((flower, k) => {
      plain.push(piece('ball', flower, [side * 1.43 + (k - 1.5) * 0.15, 1.01, 1.88], 0.06))
    })
  }
  // Hay bales stacked by the coop, with their binding cords
  for (const [x, y, z, sx, sy, sz, turn] of [[-2.75, 0.3, 1.2, 0.9, 0.6, 0.6, 0], [-2.6, 0.85, 1.15, 0.8, 0.5, 0.55, 0.3]]) {
    inked.push(piece('box', '#e8c35a', [x, y, z], [sx, sy, sz], [0, turn, 0]))
    for (const cord of [-0.25, 0.25]) {
      plain.push(piece('box', '#b5862f', [x + cord * Math.cos(turn) * sx, y, z - cord * Math.sin(turn) * sx], [0.03, sy + 0.01, sz + 0.01], [0, turn, 0]))
    }
  }
  coopModel = model(inked, plain)
  return coopModel
}

/** The yard's props, set on the ground: nests, trough, water, scattered grain and a picket fence. */
function yard(farm) {
  const ground = (x, z) => groundAt(farm, x, z)
  const inked = []
  const plain = []
  // Nests of straw under the sitting hens, with eggs peeking out
  for (const index of [1, 4]) {
    const { x, z } = nestSpot(index)
    const y = ground(x, z)
    inked.push(piece('rod', '#e8c35a', [x, y + 0.08, z], [0.42, 0.14, 0.42]))
    plain.push(piece('rod', '#c99a3a', [x, y + 0.16, z], [0.34, 0.02, 0.34]))
    for (const [dx, dz, tilt] of [[0.26, 0.12, 0.4], [0.18, 0.27, -0.3]]) {
      plain.push(piece('ball', '#fff5d8', [x + dx, y + 0.2, z + dz], [0.08, 0.1, 0.08], [tilt, 0, tilt]))
    }
  }
  // A feed trough in the middle of the yard, the hens circling it
  const ty = ground(0, 2.4)
  inked.push(piece('box', '#9d6a41', [0, ty + 0.2, 2.4], [1.2, 0.22, 0.4]))
  plain.push(piece('box', '#f0d27a', [0, ty + 0.31, 2.4], [1.05, 0.03, 0.28]))
  for (const side of [-1, 1]) plain.push(piece('box', '#704930', [side * 0.5, ty + 0.05, 2.4], [0.08, 0.1, 0.5]))
  for (let k = 0; k < 10; k++) {
    const a = k * 2.39996
    const r = 0.75 + (k % 3) * 0.12
    const gx = Math.cos(a) * r
    const gz = 2.4 + Math.sin(a) * r * 0.7
    plain.push(piece('ball', '#f0d27a', [gx, ground(gx, gz) + 0.02, gz], [0.035, 0.02, 0.035]))
  }
  // A water dish
  const wy = ground(0.8, 2.0)
  inked.push(piece('rod', '#8aa0ad', [0.8, wy + 0.06, 2], [0.28, 0.12, 0.28]))
  plain.push(piece('rod', '#7fd6f2', [0.8, wy + 0.125, 2], [0.24, 0.01, 0.24]))
  // A picket fence along the front of the yard, following the ground
  const pickets = []
  for (let x = -4.5; x <= 4.51; x += 0.5) {
    const y = ground(x, 5.5)
    pickets.push({ x, y })
    inked.push(piece('box', '#fff6e6', [x, y + 0.4, 5.5], [0.12, 0.8, 0.06]))
    plain.push(piece('pyramid', '#fff6e6', [x, y + 0.87, 5.5], [0.085, 0.14, 0.085], [0, Math.PI / 4, 0]))
  }
  for (let i = 0; i < pickets.length - 1; i++) {
    const a = pickets[i]
    const b = pickets[i + 1]
    const tilt = Math.atan2(b.y - a.y, b.x - a.x)
    for (const h of [0.3, 0.62]) plain.push(piece('box', '#f2e4cc', [(a.x + b.x) / 2, (a.y + b.y) / 2 + h, 5.47], [0.52, 0.08, 0.05], [0, 0, tilt]))
  }
  return model(inked, plain)
}

// --- Garden and farmer ---

let gardenModel = null
/** The vegetable bed: framed rows of cabbage, carrots, staked tomatoes, lettuce and pumpkins. */
function garden() {
  if (gardenModel) return gardenModel
  const inked = [
    piece('box', '#9d704b', [0.8, 0.08, 0.2], [5.2, 0.16, 3.5]),
    ...[-1, 1].map((side) => piece('box', '#b98a5a', [0.8, 0.12, 0.2 + side * 1.8], [5.4, 0.24, 0.14])),
    ...[-1, 1].map((side) => piece('box', '#b98a5a', [0.8 + side * 2.67, 0.12, 0.2], [0.14, 0.24, 3.6])),
  ]
  const plain = []
  const rows = [-1.3, -0.4, 0.5, 1.4, 2.4]
  rows.forEach((x) => plain.push(piece('box', '#7f5636', [x, 0.165, 0.2], [0.42, 0.02, 3.2])))
  const spots = [-0.8, -0.1, 0.6, 1.3]
  for (const z of spots) {
    // Cabbages
    let x = rows[0]
    inked.push(piece('ball', '#8fc860', [x, 0.3, z], [0.26, 0.2, 0.26]))
    plain.push(piece('ball', '#6aa84f', [x, 0.24, z], [0.33, 0.12, 0.33]), piece('ball', '#c3e88a', [x, 0.42, z], 0.12))
    // Carrots: orange shoulders in the soil under feathery tops
    x = rows[1]
    plain.push(piece('cone', '#f08a2c', [x, 0.2, z], [0.07, 0.1, 0.07]))
    for (const lean of [-0.3, 0, 0.3]) plain.push(piece('cone', '#5fb85f', [x + lean * 0.25, 0.38, z], [0.05, 0.32, 0.05], [0, 0, lean]))
    // Tomatoes on stakes
    x = rows[2]
    plain.push(piece('rod', '#c18b5c', [x, 0.6, z - 0.12], [0.03, 1, 0.03]))
    inked.push(piece('ball', '#4f9a4a', [x, 0.48, z], [0.2, 0.35, 0.2]))
    for (const [dx, dy] of [[0.16, 0.5], [-0.12, 0.62], [0.05, 0.36]]) plain.push(piece('ball', '#e8473c', [x + dx, dy, z + 0.14], 0.07))
    // Lettuce
    x = rows[3]
    inked.push(piece('ball', '#a4dd7c', [x, 0.24, z], [0.24, 0.14, 0.24]))
    plain.push(piece('ball', '#7fd06c', [x, 0.2, z], [0.3, 0.08, 0.3]))
  }
  // Pumpkins at the end of the bed, on their vines
  for (const z of [-0.5, 0.9]) {
    const x = rows[4]
    inked.push(piece('ball', '#f39a2e', [x, 0.32, z], [0.32, 0.22, 0.32]))
    plain.push(piece('rod', '#6b4a2a', [x, 0.57, z], [0.03, 0.1, 0.03]), piece('ball', '#5fb85f', [x + 0.28, 0.2, z - 0.25], [0.2, 0.05, 0.15]))
  }
  // A scarecrow in the far corner, arms out on a crossbar
  const [sx, sz] = [3.05, -1.25]
  inked.push(
    piece('box', '#4f8cff', [sx, 1.22, sz], [0.5, 0.55, 0.25]),
    piece('box', '#4f8cff', [sx, 1.38, sz], [1.2, 0.17, 0.17]),
    piece('ball', '#f1d38a', [sx, 1.72, sz], 0.2),
    piece('rod', '#b98a5a', [sx, 1.9, sz], [0.34, 0.03, 0.34]),
    piece('rod', '#b98a5a', [sx, 2, sz], [0.17, 0.18, 0.17]),
  )
  plain.push(
    piece('rod', '#9a6a43', [sx, 0.8, sz], [0.05, 1.6, 0.05]),
    piece('box', '#e8473c', [sx + 0.1, 1.15, sz + 0.13], [0.14, 0.14, 0.02]),
    ...[-1, 1].flatMap((side) => [
      piece('cone', '#e8c35a', [sx + side * 0.68, 1.38, sz], [0.07, 0.18, 0.07], [0, 0, -side * Math.PI / 2]),
      piece('ball', EYE, [sx + side * 0.07, 1.76, sz + 0.18], 0.025),
    ]),
    piece('box', '#6b4a2a', [sx, 1.64, sz + 0.19], [0.12, 0.02, 0.02]),
  )
  // A watering can and a basket of picked vegetables by the bed, where the farmer stands
  inked.push(
    piece('rod', '#7fa8c9', [1.6, 0.17, 2.5], [0.17, 0.3, 0.17]),
    limb('#7fa8c9', [1.72, 0.18, 2.5], [1.98, 0.42, 2.5], 0.03),
    piece('rod', '#c99a5a', [-0.4, 0.15, 2.6], [0.3, 0.3, 0.3]),
  )
  plain.push(
    piece('box', '#6f93b0', [1.6, 0.4, 2.5], [0.24, 0.04, 0.04]),
    piece('cone', '#6f93b0', [2.01, 0.45, 2.5], [0.05, 0.07, 0.05], [0, 0, -0.9]),
    piece('ball', '#e8473c', [-0.45, 0.32, 2.62], 0.09),
    piece('ball', '#e8473c', [-0.28, 0.33, 2.68], 0.08),
    piece('ball', '#8fc860', [-0.38, 0.34, 2.48], 0.12),
    piece('cone', '#f08a2c', [-0.52, 0.33, 2.52], [0.04, 0.2, 0.04], [0, 0, Math.PI / 2]),
  )
  gardenModel = model(inked, plain)
  return gardenModel
}

const SKIN = '#e7bd83'
const DENIM = '#3f6fb5'
const SHIRT = '#d9483b'
const BEARD = '#8a6a52'
let farmerModel = null
/** The farmer in four parts: legs, torso, head, and arms with the hoe held in both hands. */
function farmer() {
  if (farmerModel) return farmerModel
  const legs = model(
    [-1, 1].flatMap((side) => [
      piece('ball', DENIM, [side * 0.11, 0.42, 0], [0.1, 0.3, 0.11]),
      piece('ball', '#5a3a2a', [side * 0.11, 0.1, 0.05], [0.11, 0.09, 0.17]),
    ]),
  )
  const torso = model(
    [
      piece('ball', DENIM, [0, 0.12, 0], [0.3, 0.25, 0.21]),
      piece('ball', SHIRT, [0, 0.42, 0], [0.29, 0.27, 0.2]),
      piece('box', DENIM, [0, 0.36, 0.165], [0.3, 0.3, 0.06]),
    ],
    [
      // Plaid: darker bands across the shirt, and a collar
      ...[0.3, 0.46, 0.6].map((y) => piece('ball', '#a8342b', [0, y, 0], [0.295, 0.025, 0.205])),
      piece('rod', '#a8342b', [0, 0.66, 0], [0.13, 0.05, 0.12]),
      ...[-1, 1].flatMap((side) => [
        piece('box', DENIM, [side * 0.12, 0.56, 0.1], [0.06, 0.26, 0.05], [-0.35, 0, 0]),
        piece('ball', '#f4c95d', [side * 0.11, 0.5, 0.2], 0.025),
      ]),
      piece('box', '#355f9c', [0, 0.34, 0.2], [0.14, 0.1, 0.02]),
    ],
  )
  const head = model(
    [
      piece('ball', SKIN, [0, 0.2, 0], [0.22, 0.24, 0.21]),
      ...[-1, 1].map((side) => piece('ball', SKIN, [side * 0.21, 0.2, 0], [0.05, 0.07, 0.04])),
      piece('ball', BEARD, [0, 0.07, 0.09], [0.19, 0.15, 0.16]),
      piece('rod', '#f1d38a', [0, 0.4, 0], [0.42, 0.025, 0.42]),
      piece('rod', '#f1d38a', [0, 0.48, 0], [0.22, 0.15, 0.22]),
    ],
    [
      piece('rod', '#a84e3e', [0, 0.43, 0], [0.225, 0.04, 0.225]),
      piece('ball', '#d9a070', [0, 0.18, 0.215], [0.05, 0.045, 0.05]),
      piece('ball', BEARD, [0, 0.13, 0.2], [0.11, 0.04, 0.045]),
      ...[-1, 1].flatMap((side) => [
        piece('ball', EYE, [side * 0.075, 0.25, 0.195], [0.025, 0.03, 0.015]),
        piece('ball', '#f29a8a', [side * 0.12, 0.17, 0.17], [0.045, 0.03, 0.02]),
        piece('ball', BEARD, [side * 0.075, 0.3, 0.19], [0.045, 0.012, 0.015]),
      ]),
    ],
  )
  // The hoe's handle runs from just behind the hands out and down to the blade
  const along = new THREE.Vector3(0, -0.702, 0.712)
  const at = (s) => new THREE.Vector3(0, -0.1, 0.25).addScaledVector(along, s).toArray()
  const handle = new THREE.Quaternion().setFromUnitVectors(UP, along)
  const grips = [at(0.1), at(0.35)].map(([x, y, z], i) => [x + (i ? -0.04 : 0.04), y, z])
  const arms = model(
    [
      ...[-1, 1].flatMap((side, i) => {
        const shoulder = [side * 0.27, 0, 0]
        const elbow = [side * 0.24, -0.22, 0.14]
        return [limb(SHIRT, shoulder, elbow, 0.08), limb(SHIRT, elbow, grips[i], 0.07), piece('ball', SKIN, grips[i], 0.075)]
      }),
      piece('rod', '#9a6a43', at(0.55), [0.035, 1.4, 0.035], handle),
      piece('box', '#8a9295', at(1.27), [0.42, 0.24, 0.04], handle),
    ],
  )
  farmerModel = { legs, torso, head, arms }
  return farmerModel
}

function Farmer() {
  const torso = useRef(null)
  const head = useRef(null)
  const arms = useRef(null)
  const parts = farmer()
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    // Lift the hoe, then chop: arms swing down, the body leans into it
    const swing = Math.sin(t * 1.8)
    arms.current.rotation.x = 0.1 + swing * 0.45
    torso.current.rotation.x = 0.08 + Math.max(0, swing) * 0.14
    // A glance now and then, across at the hens
    head.current.rotation.y = Math.sin(t * 0.3) * 0.25 + THREE.MathUtils.smoothstep(Math.sin(t * 0.13), 0.9, 1) * 0.9
    head.current.rotation.x = -0.1 * Math.max(0, swing)
  })
  return (
    <group position={[0.6, 0, 2.3]} rotation-y={Math.PI}>
      <Model built={parts.legs} ink={DENIM} />
      <group ref={torso} position-y={0.72}>
        <Model built={parts.torso} ink={SHIRT} />
        <group ref={head} position-y={0.64}>
          <Model built={parts.head} ink={SKIN} />
        </group>
        <group ref={arms} position-y={0.55}>
          <Model built={parts.arms} ink={SHIRT} />
        </group>
      </group>
    </group>
  )
}

// --- The farm ---

export default function Farmstead({ farm }) {
  const props = useMemo(() => yard(farm), [farm])
  useEffect(() => () => disposeModel(props), [props])
  return (
    <group position={[farm.x, farm.y, farm.z]} rotation-y={farm.turn}>
      <group position={[-3.4, 0, -1.6]}>
        <Model built={coop()} ink={WOOD} />
      </group>
      <Model built={props} ink={WOOD} />
      <group position={[3.2, 0, -1.1]}>
        <Model built={garden()} ink="#9d704b" />
        <Farmer />
      </group>
      {[0, 1, 2, 3, 4].map((i) => <Chicken key={i} farm={farm} index={i} sitting={i === 1 || i === 4} />)}
      <Chicken farm={farm} index={5} />
      {[0, 1, 2].map((k) => <Chick key={k} farm={farm} k={k} />)}
    </group>
  )
}
