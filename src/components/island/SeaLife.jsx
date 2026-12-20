'use client'

/**
 * @file components/island/SeaLife.jsx
 * @description Life in the clear shallows round the islands, seen through the water where it thins
 * out near the shore (Scenery's Sea): tube and ball sponges, brain, branching and fan corals,
 * seaweed swaying in the swell, spiny sea urchins and sea stars on the sand; schools of bright fish
 * circling over them, sea turtles rowing slow loops (and out in the open sea, coming up to breathe
 * now and then, ripples spreading round their shells), rays gliding low over the floor, and crabs
 * scuttling sideways at the water's edge, seals off the arrival beach (Seals) and the swamp beside
 * them (Swamp). Placed once from a seeded random, only where the water is
 * shallow enough to see them. Scenery: every visitor sees the same sea, and none of it is shared.
 */

import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { SEA_UNIFORMS } from './daylight'
import { beachKit } from './beachModels'
import { visitorPosition, visitorDistance } from './visitor'
import Dolphins from './Dolphins'
import { SPAWN, heightAt } from './terrain'
import { gradientMap, outline, toon } from './toon'
import Seals from './Seals'
import Swamp from './Swamp'

// --- Palette ---

const SPONGE_COLORS = ['#ffcf3f', '#ff8f3f', '#b57bff']
const SPONGE_HOLE = '#5b2c10'
const BALL_SPONGE = '#ff9f43'
const BRAIN_COLORS = ['#ff8fab', '#f6bd60']
const BRANCH_COLORS = ['#ff6b6b', '#e85d9a']
const FAN_COLORS = ['#9b5de5', '#c77dff']
const WEED_COLORS = ['#2f9e44', '#66bb44']
const URCHIN = '#3c1f4f'
const STAR_COLORS = ['#ff7b54', '#ff4d6d', '#ffb703']
const FISH_COLORS = ['#ffd23f', '#4cc9f0', '#ff8c42', '#f15bb5', '#80ed99', '#f8f9fa']
const FISH_INK = '#3a5a7a'
const SHELL_COLORS = ['#5e7d3a', '#7a5a2e', '#4f6b4a', '#8f6b3a']
const SKIN_COLORS = ['#a7b77a', '#c2b48a', '#9fae86']
const RIPPLE = '#ffffff'
const RAY = '#7d8597'
const CRAB = '#e4572e'
const CRAB_CLAW = '#ef6f45'
const CRAB_LEGS = '#c9442a'
const EYE = '#2b1a12'

/** A seeded random, so the sea is laid out the same for everyone and on every visit. */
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

const depthAt = (x, z) => -heightAt(x, z)

// --- Shapes (shared, made once) ---

const ball = new THREE.SphereGeometry(1, 12, 9)
// A vase sponge: an open tube flaring toward its lip, standing on its foot
const tube = new THREE.CylinderGeometry(1, 0.8, 1, 9, 1, true).translate(0, 0.5, 0)
// The dark hollow just inside the lip, drawn with the tube's own matrix
const hole = new THREE.CircleGeometry(0.97, 9).rotateX(-Math.PI / 2).translate(0, 0.93, 0)
const dome = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)
const branch = new THREE.CylinderGeometry(0.35, 1, 1, 6).translate(0, 0.5, 0)
// A sea fan: a half disc standing on its straight edge
const fan = new THREE.CircleGeometry(1, 16, 0, Math.PI)
// A seaweed blade: tapering to its tip, with rows to bend along as it sways
const blade = (() => {
  const geometry = new THREE.PlaneGeometry(1, 1, 1, 8).translate(0, 0.5, 0)
  const position = geometry.attributes.position
  for (let i = 0; i < position.count; i++) position.setX(i, position.getX(i) * (1 - position.getY(i) * 0.8))
  geometry.computeVertexNormals()
  return geometry
})()
// A sea urchin: a round body bristling with spines, one along each of an icosphere's points
const urchin = (() => {
  const parts = [new THREE.SphereGeometry(0.45, 10, 8)]
  const points = new THREE.IcosahedronGeometry(1, 1).attributes.position
  const seen = new Set()
  const up = new THREE.Vector3(0, 1, 0)
  const direction = new THREE.Vector3()
  for (let i = 0; i < points.count; i++) {
    direction.fromBufferAttribute(points, i).normalize()
    const key = direction.toArray().map((n) => n.toFixed(3)).join()
    if (seen.has(key)) continue
    seen.add(key)
    const spine = new THREE.ConeGeometry(0.06, 0.9, 4).translate(0, 0.75, 0)
    spine.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction))
    parts.push(spine)
  }
  return mergeGeometries(parts)
})()
// A sea star lying flat, its thickness upward
const star = (() => {
  const shape = new THREE.Shape()
  for (let i = 0; i <= 10; i++) {
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2
    const reach = i % 2 ? 0.42 : 1
    if (i) shape.lineTo(Math.cos(angle) * reach, Math.sin(angle) * reach)
    else shape.moveTo(Math.cos(angle) * reach, Math.sin(angle) * reach)
  }
  return new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: false }).rotateX(-Math.PI / 2)
})()
// A fish about 40 cm long, nose toward +z: a plump body, a flat tail fin and a little dorsal fin
const fishShape = (() => {
  const { put, finish } = beachKit()
  put('bud', '#ffffff', 0, 0, 0, 0.084, 0.14, 0.23)
  put('bud', '#5399b4', 0, 0, -0.077, 0.087, 0.139, 0.039)
  put('pyramid', '#ffffff', 0, 0, -0.267, 0.03, 0.17, 0.13, Math.PI / 2)
  put('cone', '#fff18b', 0, 0.132, -0.045, 0.021, 0.1, 0.097, -0.33)
  for (const side of [-1, 1]) put('bud', '#122334', side * 0.058, 0.036, 0.131, 0.023)
  return finish()
})()
// A ray's middle and one wing, both flat diamonds
const diamond = new THREE.OctahedronGeometry(1, 0)
const whip = new THREE.CylinderGeometry(0.006, 0.016, 1, 4).rotateX(Math.PI / 2)
// A crab's six legs in one piece, three a side, bent down to the sand
const crabLegs = (() => {
  const legs = []
  for (const side of [-1, 1]) {
    for (const z of [-0.05, 0, 0.05]) {
      legs.push(new THREE.BoxGeometry(0.12, 0.012, 0.014).translate(side * 0.06, 0, 0).rotateZ(side * -0.45).translate(side * 0.1, -0.02, z))
    }
  }
  return mergeGeometries(legs)
})()
const barrelBody = new THREE.LatheGeometry(
  [[0, 0], [0.21, 0], [0.26, 0.05], [0.3, 0.2], [0.31, 0.36], [0.3, 0.53], [0.26, 0.68], [0.21, 0.72], [0, 0.72]].map(([r, y]) => new THREE.Vector2(r, y)),
  12,
)
const barrelHoop = new THREE.TorusGeometry(0.3, 0.035, 6, 12).rotateX(Math.PI / 2)
const barrelLid = new THREE.CylinderGeometry(0.225, 0.225, 0.025, 12)
const barrelStave = new THREE.BoxGeometry(0.012, 0.48, 0.006)
const barrelLidStave = new THREE.BoxGeometry(0.36, 0.008, 0.05)

// --- Materials ---

const swaying = new Map()
/** Seaweed's material: toon, both faces, each blade bending in the swell from its foot. */
function swayMaterial(color) {
  if (!swaying.has(color)) {
    const material = new THREE.MeshToonMaterial({ color, gradientMap: gradientMap(), side: THREE.DoubleSide })
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = SEA_UNIFORMS.uTime
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform float uTime;\nvoid main() {').replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
        #ifdef USE_INSTANCING
          // Each clump in its own time, the tip swinging furthest (z is scaled with the blade's height)
          float phase = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.45;
          float bend = position.y * position.y;
          transformed.z += sin(uTime * 1.3 + phase) * 0.22 * bend;
          transformed.x += cos(uTime * 1.7 + phase * 1.3) * 0.15 * bend;
        #endif`,
      )
    }
    material.customProgramCacheKey = () => 'hup-seaweed'
    swaying.set(color, material)
  }
  return swaying.get(color)
}

// --- Laying out the sea floor ---

const matrixOf = (x, y, z, { turn = 0, tiltX = 0, tiltZ = 0, sx = 1, sy = 1, sz = 1 } = {}) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, turn, tiltZ, 'YXZ')), new THREE.Vector3(sx, sy, sz))

// A share of the sea's life gathers off the arrival beach, where every visitor comes ashore
const NEAR_SHARE = 0.35
const NEAR_REACH = 55

/**
 * A point to try: off the arrival beach now and then (`nearShare` of the time), otherwise anywhere
 * in the sea round the islands short of `margin` from its edge (LIFE_REACH), thinning out toward the edge so the main
 * island's shallows stay the busiest.
 */
/** How far out the sea life lives: round the main island and its rings, not out to the pirates' island. */
const LIFE_REACH = 175

function pickPoint(rand, nearShare, margin) {
  const angle = rand() * Math.PI * 2
  if (rand() < nearShare) {
    const reach = Math.sqrt(rand()) * NEAR_REACH
    return { x: SPAWN.x + Math.cos(angle) * reach, z: SPAWN.z + Math.sin(angle) * reach }
  }
  const reach = rand() * (LIFE_REACH - margin)
  return { x: Math.cos(angle) * reach, z: Math.sin(angle) * reach }
}

/**
 * Spots on the sea floor `min` to `max` metres down, at least `gap` from each other and from
 * everything placed before them (`taken`).
 */
function scatter(rand, count, { min, max, gap }, taken) {
  const spots = []
  for (let tries = 0; spots.length < count && tries < count * 300; tries++) {
    const { x, z } = pickPoint(rand, NEAR_SHARE, 4)
    const depth = depthAt(x, z)
    if (depth < min || depth > max || taken.some((spot) => Math.hypot(spot.x - x, spot.z - z) < gap)) continue
    const spot = { x, z, floor: -depth, depth, turn: rand() * Math.PI * 2, size: 0.75 + rand() * 0.5, pick: rand() }
    spots.push(spot)
    taken.push(spot)
  }
  return spots
}

/**
 * A closed loop (an ellipse) whose water stays between `min` and `max` deep all the way round,
 * off the arrival beach when `near`.
 */
function loopIn(rand, { min, max, radius: [least, most], near = false }) {
  for (let tries = 0; tries < 600; tries++) {
    const { x, z } = pickPoint(rand, near ? 1 : 0, most + 4)
    const rx = least + rand() * (most - least)
    const rz = rx * (0.6 + rand() * 0.4)
    let shallowest = Infinity
    let ok = true
    for (let k = 0; k < 24 && ok; k++) {
      const a = (k / 24) * Math.PI * 2
      const depth = depthAt(x + Math.cos(a) * rx, z + Math.sin(a) * rz)
      shallowest = Math.min(shallowest, depth)
      ok = depth >= min && depth <= max
    }
    if (ok) return { x, z, rx, rz, shallowest, phase: rand() * Math.PI * 2, way: rand() < 0.5 ? -1 : 1 }
  }
  return null
}

function layOut() {
  const rand = seeded(20261208)
  const taken = []
  const beds = []
  const bed = (key, geometry, material, line, matrices) => beds.push({ key, geometry, material, line, matrices })
  const byColor = (colors) => colors.map(() => [])

  // Vase sponges, three to five to a cluster, each short of the surface
  const tubes = byColor(SPONGE_COLORS)
  for (const spot of scatter(rand, 80, { min: 0.8, max: 3, gap: 2.2 }, taken)) {
    const list = tubes[Math.floor(spot.pick * SPONGE_COLORS.length)]
    const count = 3 + Math.floor(rand() * 3)
    for (let i = 0; i < count; i++) {
      const angle = spot.turn + (i / count) * Math.PI * 2
      const out = i ? 0.12 + rand() * 0.18 : 0
      const width = (0.07 + rand() * 0.06) * spot.size
      const height = Math.min((0.3 + rand() * 0.5) * spot.size, spot.depth - 0.25)
      list.push(matrixOf(spot.x + Math.cos(angle) * out, spot.floor - 0.03, spot.z + Math.sin(angle) * out, { turn: angle, tiltX: out * 0.9, sx: width, sy: height, sz: width }))
    }
  }
  tubes.forEach((matrices, i) => {
    bed(`tube${i}`, tube, toon(SPONGE_COLORS[i], { side: THREE.DoubleSide }), outline(SPONGE_COLORS[i]), matrices)
  })
  bed('holes', hole, toon(SPONGE_HOLE), null, tubes.flat())

  // Ball sponges, half sunk in the sand
  const balls = scatter(rand, 40, { min: 0.8, max: 3, gap: 1.8 }, taken).map((spot) => {
    const r = (0.14 + rand() * 0.12) * spot.size
    return matrixOf(spot.x, spot.floor + r * 0.35, spot.z, { sx: r, sy: r * 0.85, sz: r })
  })
  bed('balls', ball, toon(BALL_SPONGE), outline(BALL_SPONGE), balls)

  // Brain corals: low domes
  const brains = byColor(BRAIN_COLORS)
  for (const spot of scatter(rand, 50, { min: 0.9, max: 3.2, gap: 2.2 }, taken)) {
    const r = (0.3 + rand() * 0.25) * spot.size
    brains[Math.floor(spot.pick * BRAIN_COLORS.length)].push(matrixOf(spot.x, spot.floor - 0.04, spot.z, { turn: spot.turn, sx: r, sy: Math.min(r * 0.65, spot.depth - 0.25), sz: r }))
  }
  brains.forEach((matrices, i) => bed(`brain${i}`, dome, toon(BRAIN_COLORS[i]), outline(BRAIN_COLORS[i]), matrices))

  // Branching corals: a bush of tapering arms leaning out from the middle
  const branches = byColor(BRANCH_COLORS)
  for (const spot of scatter(rand, 40, { min: 1, max: 3.2, gap: 2.2 }, taken)) {
    const list = branches[Math.floor(spot.pick * BRANCH_COLORS.length)]
    const count = 5 + Math.floor(rand() * 3)
    for (let i = 0; i < count; i++) {
      const length = Math.min((0.35 + rand() * 0.4) * spot.size, spot.depth - 0.3)
      const width = 0.04 * spot.size
      list.push(matrixOf(spot.x, spot.floor - 0.02, spot.z, { turn: spot.turn + (i / count) * Math.PI * 2, tiltX: i ? 0.25 + rand() * 0.45 : 0, sx: width, sy: length, sz: width }))
    }
  }
  branches.forEach((matrices, i) => bed(`branch${i}`, branch, toon(BRANCH_COLORS[i]), outline(BRANCH_COLORS[i]), matrices))

  // Sea fans, standing across the swell (flat, so no outline)
  const fans = byColor(FAN_COLORS)
  for (const spot of scatter(rand, 30, { min: 1.1, max: 3.2, gap: 2.6 }, taken)) {
    const r = Math.min((0.35 + rand() * 0.25) * spot.size, spot.depth - 0.25)
    fans[Math.floor(spot.pick * FAN_COLORS.length)].push(matrixOf(spot.x, spot.floor - 0.03, spot.z, { turn: spot.turn, sx: r, sy: r, sz: r }))
  }
  fans.forEach((matrices, i) => bed(`fan${i}`, fan, toon(FAN_COLORS[i], { side: THREE.DoubleSide }), null, matrices))

  // Seaweed: clumps of blades, the tallest still under the surface
  const weeds = byColor(WEED_COLORS)
  for (const spot of scatter(rand, 110, { min: 0.8, max: 3.2, gap: 1.8 }, taken)) {
    const list = weeds[Math.floor(spot.pick * WEED_COLORS.length)]
    const count = 3 + Math.floor(rand() * 3)
    for (let i = 0; i < count; i++) {
      const angle = rand() * Math.PI * 2
      const out = rand() * 0.25
      const height = Math.min(0.5 + rand() * 0.8, spot.depth - 0.25)
      list.push(matrixOf(spot.x + Math.cos(angle) * out, spot.floor - 0.02, spot.z + Math.sin(angle) * out, { turn: rand() * Math.PI, sx: 0.1 + rand() * 0.06, sy: height, sz: height }))
    }
  }
  weeds.forEach((matrices, i) => bed(`weed${i}`, blade, swayMaterial(WEED_COLORS[i]), null, matrices))

  // Sea urchins and sea stars on the sand, out to the shallows where waders can see them
  const urchins = scatter(rand, 70, { min: 0.5, max: 2.6, gap: 1.4 }, taken).map((spot) => {
    const r = (0.12 + rand() * 0.07) * spot.size
    return matrixOf(spot.x, spot.floor + r * 0.3, spot.z, { turn: spot.turn, sx: r, sy: r, sz: r })
  })
  bed('urchins', urchin, toon(URCHIN), outline(URCHIN), urchins)
  const stars = byColor(STAR_COLORS)
  for (const spot of scatter(rand, 60, { min: 0.3, max: 2.4, gap: 1.4 }, taken)) {
    const r = (0.14 + rand() * 0.08) * spot.size
    stars[Math.floor(spot.pick * STAR_COLORS.length)].push(matrixOf(spot.x, spot.floor + 0.005, spot.z, { turn: spot.turn, sx: r, sy: r * 0.45, sz: r }))
  }
  stars.forEach((matrices, i) => bed(`star${i}`, star, toon(STAR_COLORS[i]), outline(STAR_COLORS[i]), matrices))

  // Schools: a few fish each, bunched along one loop at mid water
  const fish = []
  for (let s = 0; s < 18; s++) {
    const loop = loopIn(rand, { min: 1.1, max: 4.5, radius: [1.6, 3.8], near: s < 7 })
    if (!loop) continue
    const school = { ...loop, y: -loop.shallowest * 0.5, speed: (0.6 + rand() * 0.3) / loop.rx, color: FISH_COLORS[s % FISH_COLORS.length] }
    const count = 6 + Math.floor(rand() * 4)
    for (let i = 0; i < count; i++) {
      fish.push({ school, lead: rand() * 0.9, lane: (rand() - 0.5) * 0.7, rise: (rand() - 0.5) * 0.24, size: 0.8 + rand() * 0.35, tint: (rand() - 0.5) * 0.16 })
    }
  }

  // Turtles row wide loops a little above the floor, each its own size and shell
  const looks = () => ({
    size: 0.8 + rand() * 0.5,
    shell: SHELL_COLORS[Math.floor(rand() * SHELL_COLORS.length)],
    skin: SKIN_COLORS[Math.floor(rand() * SKIN_COLORS.length)],
  })
  const turtles = []
  // A loop of its own: no two turtles circling the same patch of water
  const turtleLoop = (options) => {
    for (let tries = 0; tries < 8; tries++) {
      const loop = loopIn(rand, options)
      if (loop && turtles.every((other) => Math.hypot(other.x - loop.x, other.z - loop.z) > other.rx + loop.rx + 2)) return loop
    }
    return null
  }
  for (let i = 0; i < 6; i++) {
    const loop = turtleLoop({ min: 1.5, max: 4.5, radius: [5, 11], near: i < 2 })
    if (loop) turtles.push({ ...loop, ...looks() })
  }
  // Out where the sea floor drops away toward the rim the water closes up, so these are seen mostly
  // when they come up to breathe
  for (let i = 0; i < 5; i++) {
    const loop = turtleLoop({ min: 3.5, max: 7, radius: [6, 10] })
    if (loop) turtles.push({ ...loop, ...looks(), breath: { every: 16 + rand() * 10, offset: rand() * 30 } })
  }
  // Rays glide close over the floor
  const rays = [0, 1, 2].map((i) => loopIn(rand, { min: 1, max: 3.6, radius: [4, 8], near: i === 0 })).filter(Boolean)
  // Crabs scuttle where the water is barely ankle deep
  const crabs = scatter(rand, 9, { min: 0.15, max: 0.55, gap: 8 }, []).map((spot) => ({ ...spot, phase: rand() * Math.PI * 2 }))
  // A barrel drifts just beyond the swamp, beside the seal rock.
  const barrelRandom = seeded(20261211)
  const barrel = { x: 14, z: 67, rx: 3, rz: 2, phase: barrelRandom() * Math.PI * 2, way: barrelRandom() < 0.5 ? -1 : 1 }

  return { beds: beds.filter((entry) => entry.matrices.length), fish, turtles, rays, crabs, barrel }
}

// --- Pieces ---

/** One instanced shape across the sea floor, with its outline when it has one. */
function Bed({ geometry, material, line, matrices }) {
  const body = useRef(null)
  const hull = useRef(null)
  useLayoutEffect(() => {
    for (const mesh of [body.current, hull.current]) {
      if (!mesh) continue
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix))
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
    }
  }, [matrices])
  return (
    <>
      <instancedMesh ref={body} args={[geometry, material, matrices.length]} receiveShadow />
      {line && <instancedMesh ref={hull} args={[geometry, line, matrices.length]} />}
    </>
  )
}

/** A toon shape with its ink outline. */
function Part({ geometry, color, position, scale, rotation, line = true }) {
  return (
    <group position={position} scale={scale} rotation={rotation}>
      <mesh geometry={geometry} material={toon(color)} />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

/** Every school's fish in one instanced mesh, each its school's colour a shade lighter or darker. */
function Schools({ fish }) {
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const body = useRef(null)
  const hull = useRef(null)
  const dummy = useMemo(() => new THREE.Object3D(), [])
  useLayoutEffect(() => {
    if (!body.current) return
    const color = new THREE.Color()
    fish.forEach((one, i) => body.current.setColorAt(i, color.set(one.school.color).offsetHSL(0, 0, one.tint)))
    body.current.instanceColor.needsUpdate = true
  }, [fish])
  useFrame(({ clock, scene }) => {
    if (!body.current || (motion.matches && body.current.userData.placed)) return
    const t = clock.elapsedTime
    const visitor = visitorPosition(scene, t)
    fish.forEach((one, i) => {
      const { school } = one
      const angle = school.phase + t * school.speed * school.way + one.lead * school.way
      const x = school.x + Math.cos(angle) * (school.rx + one.lane)
      const z = school.z + Math.sin(angle) * (school.rz + one.lane)
      // Nose along the loop, with a little tail-driven wiggle
      const heading = Math.atan2(-Math.sin(angle) * school.rx * school.way, Math.cos(angle) * school.rz * school.way)
      const startle = 1 - THREE.MathUtils.smoothstep(visitorDistance(visitor, x, z), 0.5, 3.2)
      const spread = startle * (i % 2 ? 0.36 : -0.36)
      dummy.position.set(x + Math.cos(angle) * spread, school.y + one.rise * (1 + startle) + Math.sin(t * 1.3 + i) * 0.04, z + Math.sin(angle) * spread)
      dummy.rotation.set(0, heading + Math.sin(t * 9 + i * 1.7) * 0.12, 0)
      dummy.scale.setScalar(one.size * 1.25)
      dummy.updateMatrix()
      body.current.setMatrixAt(i, dummy.matrix)
      hull.current.setMatrixAt(i, dummy.matrix)
    })
    body.current.userData.placed = true
    body.current.instanceMatrix.needsUpdate = true
    hull.current.instanceMatrix.needsUpdate = true
  })
  if (!fish.length) return null
  return (
    <>
      <instancedMesh ref={body} args={[fishShape, toon('#ffffff', { vertexColors: true }), fish.length]} frustumCulled={false} />
      <instancedMesh ref={hull} args={[fishShape, outline(FISH_INK), fish.length]} frustumCulled={false} />
    </>
  )
}

/** Where along its loop something is at time `t`, and which way it faces there. */
function alongLoop(loop, t, speed) {
  const angle = loop.phase + t * speed * loop.way
  return {
    x: loop.x + Math.cos(angle) * loop.rx,
    z: loop.z + Math.sin(angle) * loop.rz,
    heading: Math.atan2(-Math.sin(angle) * loop.rx * loop.way, Math.cos(angle) * loop.rz * loop.way),
  }
}

const smooth = (a, b, v) => {
  const k = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return k * k * (3 - 2 * k)
}

/**
 * How far up a breathing turtle is at time `t`, from 0 (cruising deep) to 1 (shell at the surface):
 * it rises, floats a few breaths, dives, then cruises the rest of its cycle.
 */
function surfaced({ every, offset }, t) {
  const u = ((t + offset) % every) / every
  return smooth(0, 0.14, u) * (1 - smooth(0.32, 0.46, u))
}

const ring = new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2)

/**
 * A sea turtle: a domed shell over a paler body, rowing with its front flippers. One with a
 * `breath` cycle cruises in the open sea and comes up now and then, nose first, ripples spreading
 * round its shell while it floats.
 */
function Turtle({ loop, index }) {
  const turtle = useRef(null)
  const flippers = useRef([])
  const ripple = useRef(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + index * 7
    const { x, z, heading } = alongLoop(loop, t, (loop.breath ? 0.6 : 0.45) / loop.rx)
    let y = -loop.shallowest * 0.55 + Math.sin(t * 0.8) * 0.06
    let pitch = 0
    if (loop.breath) {
      const deep = -Math.min(1.6, loop.shallowest - 0.5)
      const up = surfaced(loop.breath, t)
      // Nose up while rising, down while diving, from how the height is changing
      const change = surfaced(loop.breath, t + 0.25) - up
      y = deep + (-0.02 * loop.size - deep) * up + Math.sin(t * 1.4) * 0.02 * up
      pitch = Math.max(-0.45, Math.min(0.45, -change * 6))
      const r = ripple.current
      if (r) {
        const grow = (t * 0.5) % 1
        r.position.set(x, 0.03, z)
        r.scale.setScalar((0.5 + grow * 0.9) * loop.size)
        r.material.opacity = smooth(0.85, 1, up) * (1 - grow) * 0.6
        r.visible = r.material.opacity > 0.01
      }
    }
    turtle.current.position.set(x, y, z)
    turtle.current.rotation.set(pitch, heading, 0, 'YXZ')
    const stroke = Math.sin(t * 1.6)
    flippers.current.forEach((flipper, i) => {
      if (!flipper) return
      const side = i % 2 ? 1 : -1
      flipper.rotation.z = side * stroke * (i < 2 ? 0.5 : 0.18)
    })
  })
  const { shell, skin, size } = loop
  return (
    <>
      <group ref={turtle} scale={size}>
        <Part geometry={ball} color={shell} position={[0, 0.03, 0]} scale={[0.32, 0.12, 0.4]} />
        <Part geometry={ball} color={skin} position={[0, -0.02, 0]} scale={[0.29, 0.08, 0.37]} line={false} />
        <Part geometry={ball} color={skin} position={[0, 0.01, 0.46]} scale={[0.1, 0.085, 0.13]} />
        <mesh geometry={ball} material={toon(EYE)} position={[0.06, 0.05, 0.52]} scale={0.018} />
        <mesh geometry={ball} material={toon(EYE)} position={[-0.06, 0.05, 0.52]} scale={0.018} />
        {/* Front flippers (0, 1), then back (2, 3), each turning at the shoulder */}
        {[
          [-0.27, 0.16, 0.3, 0.09],
          [0.27, 0.16, 0.3, 0.09],
          [-0.2, -0.3, 0.12, 0.06],
          [0.2, -0.3, 0.12, 0.06],
        ].map(([sx, sz, length, width], i) => (
          <group key={i} ref={(flipper) => { flippers.current[i] = flipper }} position={[sx, -0.02, sz]}>
            <Part geometry={ball} color={skin} position={[Math.sign(sx) * length * 0.8, 0, -length * 0.25]} rotation={[0, Math.sign(sx) * 0.5, 0]} scale={[length, 0.025, width]} />
          </group>
        ))}
      </group>
      {loop.breath && (
        <mesh ref={ripple} geometry={ring} visible={false}>
          <meshBasicMaterial color={RIPPLE} transparent opacity={0} depthWrite={false} />
        </mesh>
      )}
    </>
  )
}

/** A ray gliding close over the sand, its wings rippling. */
function Ray({ loop, index }) {
  const ray = useRef(null)
  const wings = useRef([])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime + index * 5
    const { x, z, heading } = alongLoop(loop, t, 0.55 / loop.rx)
    ray.current.position.set(x, heightAt(x, z) + 0.28 + Math.sin(t * 1.1) * 0.05, z)
    ray.current.rotation.y = heading
    wings.current.forEach((wing, i) => {
      if (wing) wing.rotation.z = (i ? -1 : 1) * Math.sin(t * 2.2) * 0.32
    })
  })
  return (
    <group ref={ray}>
      <Part geometry={diamond} color={RAY} scale={[0.2, 0.06, 0.42]} />
      {[-1, 1].map((side, i) => (
        <group key={side} ref={(wing) => { wings.current[i] = wing }} position={[side * 0.12, 0, 0]}>
          <Part geometry={diamond} color={RAY} position={[side * 0.24, 0, -0.02]} scale={[0.3, 0.03, 0.3]} />
        </group>
      ))}
      <mesh geometry={whip} material={toon(RAY)} position={[0, 0, -0.75]} scale={[1, 1, 0.7]} />
    </group>
  )
}

/** A wooden barrel bobbing and drifting across the sea surface. */
function FloatingBarrel({ loop }) {
  const barrel = useRef(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const { x, z, heading } = alongLoop(loop, t + loop.phase, 0.12 / loop.rx)
    if (!barrel.current) return
    barrel.current.position.set(x, -0.15 + Math.sin(t * 1.1 + loop.phase) * 0.025, z)
    barrel.current.rotation.set(Math.sin(t * 0.8 + loop.phase) * 0.035, heading, Math.sin(t * 0.6 + loop.phase) * 0.07, 'YXZ')
  })
  return (
    <group ref={barrel}>
      <Part geometry={barrelBody} color="#d58a3d" />
      {[0.16, 0.56].map((y) => (
        <Part key={y} geometry={barrelHoop} color="#69777b" position={[0, y, 0]} scale={[1.04, 1.04, 1]} />
      ))}
      <Part geometry={barrelLid} color="#e9a34b" position-y={0.71} />
      {[-1, 0, 1].map((i) => (
        <Part key={i} geometry={barrelLidStave} color={i ? '#bd7837' : '#d79549'} position={[0, 0.728, i * 0.07]} />
      ))}
      {Array.from({ length: 10 }, (_, i) => {
        const angle = (i / 10) * Math.PI * 2
        return (
          <Part
            key={i}
            geometry={barrelStave}
            color="#a86631"
            position={[Math.sin(angle) * 0.3, 0.36, Math.cos(angle) * 0.3]}
            rotation-y={angle}
          />
        )
      })}
      <Part geometry={ball} color="#86532f" position={[0.07, 0.73, 0.04]} scale={[0.035, 0.012, 0.035]} line={false} />
    </group>
  )
}

/** A crab scuttling sideways back and forth along the sand, pausing at each end. */
function Crab({ spot }) {
  const crab = useRef(null)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime * 0.55 + spot.phase
    // Eased so it lingers at each end of its run, legs twitching only while it moves
    const run = Math.sin(t)
    const offset = Math.sign(run) * Math.min(1, Math.abs(run) * 1.4) * 0.7
    const x = spot.x + Math.cos(spot.turn) * offset
    const z = spot.z - Math.sin(spot.turn) * offset
    const moving = Math.abs(Math.cos(t)) > 0.3
    crab.current.position.set(x, heightAt(x, z) + 0.05 + (moving ? Math.abs(Math.sin(clock.elapsedTime * 14)) * 0.012 : 0), z)
  })
  return (
    <group ref={crab} rotation-y={spot.turn}>
      <Part geometry={ball} color={CRAB} scale={[0.14, 0.06, 0.1]} />
      {[-1, 1].map((side) => (
        <group key={side}>
          <Part geometry={ball} color={CRAB_CLAW} position={[side * 0.15, 0.01, 0.1]} scale={[0.05, 0.035, 0.06]} />
          <mesh geometry={ball} material={toon(EYE)} position={[side * 0.04, 0.07, 0.08]} scale={0.018} />
        </group>
      ))}
      <mesh geometry={crabLegs} material={toon(CRAB_LEGS)} />
    </group>
  )
}

export default function SeaLife() {
  const life = useMemo(() => layOut(), [])
  return (
    <>
      {life.beds.map(({ key, ...entry }) => (
        <Bed key={key} {...entry} />
      ))}
      <Schools fish={life.fish} />
      <Dolphins />
      {life.turtles.map((loop, i) => (
        <Turtle key={i} loop={loop} index={i} />
      ))}
      {life.rays.map((loop, i) => (
        <Ray key={i} loop={loop} index={i} />
      ))}
      <Swamp />
      {life.barrel && <FloatingBarrel loop={life.barrel} />}
      {life.crabs.map((spot, i) => (
        <Crab key={i} spot={spot} />
      ))}
      <Seals />
    </>
  )
}
