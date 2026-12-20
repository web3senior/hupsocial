'use client'

/**
 * @file components/island/Swamp.jsx
 * @description The swamp beside the seal rock: murky green water under a drifting carpet of
 * duckweed that parts round anyone wading through it (and round the alligator), lily pads with
 * flowers, cattails, a mudbank, and a rowboat tied up at the edge. Living in it:
 *  - an alligator that cruises with only its eyes and back above the water, bubbles rising over
 *    it, and surfaces to snap its jaws at anyone who wades too close;
 *  - a crocodile basking open-mouthed on the mudbank, which shuts its jaws and slides into the
 *    water when someone comes near, and crawls back out once they have gone;
 *  - a duck leading three ducklings in a line, who hurry along when someone gets close;
 *  - a frog on a lily pad, croaking, who hops to another pad when someone steps up.
 * Scenery: every visitor sees the same swamp laid out the same way, and only their own walker
 * stirs it.
 */

import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SEA_UNIFORMS } from './daylight'
import { gradientMap, outline, toon } from './toon'
import { visitorDistance, visitorPosition } from './visitor'
import { SWAMP } from './terrain'

// --- Where it is ---

/** The swamp's middle in the world, and its half-widths along x and z (terrain's SWAMP). */
export const SWAMP_CENTER = { x: SWAMP.x, z: SWAMP.z }
const SWAMP_RX = SWAMP.rx
const SWAMP_RZ = SWAMP.rz
// Just above the sea's surface, so the murk reads over the clear shallows
const SURFACE = SWAMP.surface

// The mudbank the crocodile basks on (swamp-local), and the water it slides into
const MUDBANK = { x: 3.0, z: -3.6, rx: 1.5, rz: 0.7, top: 0.14 }
const CROC_WATER = { x: 1.35, z: -3.6 }

// The alligator's cruise, the duck family's loop and the lily pads (swamp-local)
// speed is radians a second round the loop: about 0.22 m/s along it
const GATOR_LOOP = { rx: 5.6, rz: 2.8, speed: 0.04 }
const DUCK_LOOP = { x: -1.2, z: 0.6, rx: 3.6, rz: 1.9 }
const PADS = [
  [-3.1, -1.4, 0.68], [-1.6, 0.9, 0.58], [2.6, -1.3, 0.76],
  [3.4, 1.25, 0.62], [0.2, 2.5, 0.54], [-4.6, 1.6, 0.6], [5.6, -0.4, 0.5],
]
const FLOWERS = [0, 3, 5]
// The pads the frog hops between, in order
const FROG_PADS = [0, 1, 4, 3, 2]
const REEDS = [
  [-6.1, -1.1, -0.5], [-5.4, 0.8, 0.65], [5.9, -1.2, -0.4], [5.4, 1.4, 0.2],
  [-1.4, 3.8, -0.3], [2.4, -3.7, 0.5], [-6.6, 0.1, 0.1], [-3.8, 3.2, 0.9],
  [4.3, 2.9, -0.7], [6.6, 0.5, 0.3], [-2.8, -3.6, 0.4], [4.4, -3.3, -0.2],
]
const BOAT = { x: -6.3, z: -2.2, turn: 0.9 }

// How close (metres) someone must come before each animal notices
const GATOR_NOTICES = 3.4
const CROC_NOTICES = 4.2
const CROC_CALM = 7.5
const DUCKS_NOTICE = 3
const FROG_NOTICES = 1.8

// --- Palette ---

const MURK = '#2f4a2c'
const DUCKWEED = ['#8fc43a', '#a7d24a', '#76a832']
const PAD_COLORS = ['#6d8746', '#829b50']
const MUD = '#6b5338'
const MUD_WET = '#57432d'
const RIPPLE = '#cfdc9a'
const EYE = '#2b1a12'
const TOOTH = '#f6f1dc'
const MOUTH = '#d9817a'

const GATOR = { skin: '#647d43', belly: '#94a365', scute: '#4c6738', snout: { length: 0.34, width: 0.29 } }
const CROC = { skin: '#7a8248', belly: '#c4be82', scute: '#5d6537', snout: { length: 0.5, width: 0.19 } }

// --- Helpers ---

const smooth = (from, to, value) => THREE.MathUtils.smoothstep(value, from, to)
const world = (x, z) => ({ x: SWAMP_CENTER.x + x, z: SWAMP_CENTER.z + z })

/** Turns `from` toward `to` (radians) by at most `rate` of the way, round the short side. */
const turnToward = (from, to, rate) => {
  const gap = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return from + gap * Math.min(1, rate)
}

/** A point on an ellipse round (cx, cz) and the heading of travel there (nose +z, counterclockwise). */
const onLoop = (cx, cz, rx, rz, angle) => ({
  x: cx + Math.cos(angle) * rx,
  z: cz + Math.sin(angle) * rz,
  heading: Math.atan2(-Math.sin(angle) * rx, Math.cos(angle) * rz),
})

/** A seeded random, so the swamp is laid out the same for everyone. */
const seeded = (seed) => {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// --- Shapes (shared, made once) ---

const ball = new THREE.SphereGeometry(1, 12, 9)
const ring = new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2)
const tooth = new THREE.ConeGeometry(0.018, 0.05, 4)
const scute = new THREE.ConeGeometry(0.055, 0.12, 4)
const reptileTail = new THREE.ConeGeometry(0.24, 1.35, 10, 2).rotateX(-Math.PI / 2)
const beak = new THREE.ConeGeometry(0.05, 0.12, 6).rotateX(Math.PI / 2)
const petal = new THREE.ConeGeometry(0.07, 0.2, 4)
const reedStem = new THREE.CylinderGeometry(0.024, 0.038, 0.74, 5)
const reedHead = new THREE.CylinderGeometry(0.035, 0.035, 0.16, 6)
const reedLeaf = new THREE.ConeGeometry(0.055, 0.64, 4)
const post = new THREE.CylinderGeometry(0.06, 0.07, 1, 6)
const oar = new THREE.CylinderGeometry(0.018, 0.018, 1.5, 5)
// The boat's hull: the lower half of a sphere, stretched long
const hull = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)
const floor = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2)

const swampShape = (() => {
  const shape = new THREE.Shape()
  for (let i = 0; i < 40; i++) {
    const angle = (i / 40) * Math.PI * 2
    const edge = 1 + Math.sin(angle * 3 + 0.4) * 0.055 + Math.sin(angle * 5 - 0.7) * 0.035
    const x = Math.cos(angle) * SWAMP_RX * edge
    const z = Math.sin(angle) * SWAMP_RZ * edge
    if (i === 0) shape.moveTo(x, z)
    else shape.lineTo(x, z)
  }
  shape.closePath()
  return new THREE.ShapeGeometry(shape, 24).rotateX(-Math.PI / 2)
})()
const murkMaterial = new THREE.MeshToonMaterial({ color: MURK, gradientMap: gradientMap(), transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide })

const lilyPad = (() => {
  const shape = new THREE.Shape()
  shape.absarc(0, 0, 0.52, 0.38, Math.PI * 2 - 0.38, false)
  shape.lineTo(0, 0)
  shape.closePath()
  return new THREE.ShapeGeometry(shape, 12).rotateX(-Math.PI / 2)
})()

// --- Duckweed ---

// A duckweed frond: a little five-sided leaf lying flat on the water
const frond = new THREE.CircleGeometry(1, 5).rotateX(-Math.PI / 2)

// Who stirs the weed: the visitor (y > 0.6 means out of the water, so nothing is pushed) and the
// alligator's head
const STIR = {
  uVisitor: { value: new THREE.Vector3(0, 99, 0) },
  uGator: { value: new THREE.Vector3(0, 99, 0) },
}

const duckweedMaterial = (() => {
  const material = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: gradientMap(), side: THREE.DoubleSide })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = SEA_UNIFORMS.uTime
    shader.uniforms.uVisitor = STIR.uVisitor
    shader.uniforms.uGator = STIR.uGator
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float uTime;\nuniform vec3 uVisitor;\nuniform vec3 uGator;\nvoid main() {')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `vec4 mvPosition = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          // Each frond drifts lazily, and is pushed aside round whoever moves through it
          vec2 root = ( instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xz;
          vec2 drift = vec2( sin( uTime * 0.35 + root.y * 0.8 ), cos( uTime * 0.3 + root.x * 0.7 ) ) * 0.06;
          vec2 fromVisitor = root - uVisitor.xz;
          float visitorPush = ( 1.0 - smoothstep( 0.25, 1.4, length( fromVisitor ) ) ) * step( uVisitor.y, 0.6 ) * 0.7;
          vec2 fromGator = root - uGator.xz;
          float gatorPush = ( 1.0 - smoothstep( 0.2, 0.9, length( fromGator ) ) ) * 0.45;
          mvPosition.xz += drift + normalize( fromVisitor + 1e-4 ) * visitorPush + normalize( fromGator + 1e-4 ) * gatorPush;
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`,
      )
  }
  material.customProgramCacheKey = () => 'hup-duckweed'
  return material
})()

/** Clumps of duckweed: thick patches with loose fronds between, clear of the mudbank. */
function layDuckweed() {
  const rand = seeded(20261213)
  const clumps = Array.from({ length: 9 }, () => {
    const angle = rand() * Math.PI * 2
    const reach = 0.25 + rand() * 0.6
    return { x: Math.cos(angle) * SWAMP_RX * reach, z: Math.sin(angle) * SWAMP_RZ * reach, r: 1.2 + rand() * 1.5 }
  })
  const fronds = []
  for (let tries = 0; fronds.length < 1800 && tries < 20000; tries++) {
    let x
    let z
    if (rand() < 0.82) {
      // In a clump, thicker toward its middle
      const clump = clumps[Math.floor(rand() * clumps.length)]
      const angle = rand() * Math.PI * 2
      const reach = clump.r * Math.pow(rand(), 0.8)
      x = clump.x + Math.cos(angle) * reach
      z = clump.z + Math.sin(angle) * reach
    } else {
      x = (rand() * 2 - 1) * SWAMP_RX
      z = (rand() * 2 - 1) * SWAMP_RZ
    }
    if ((x / SWAMP_RX) ** 2 + (z / SWAMP_RZ) ** 2 > 0.88) continue
    if (((x - MUDBANK.x) / (MUDBANK.rx + 0.15)) ** 2 + ((z - MUDBANK.z) / (MUDBANK.rz + 0.15)) ** 2 < 1) continue
    fronds.push({ x, z, size: 0.045 + rand() * 0.06, turn: rand() * Math.PI * 2, color: Math.floor(rand() * DUCKWEED.length) })
  }
  return fronds
}

function Duckweed() {
  const mesh = useRef(null)
  const fronds = useMemo(() => layDuckweed(), [])
  // Laid out before the first frame, so the colours are there when the material first compiles
  useLayoutEffect(() => {
    if (!mesh.current) return
    const matrix = new THREE.Matrix4()
    const turn = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const color = new THREE.Color()
    fronds.forEach((leaf, i) => {
      const spot = world(leaf.x, leaf.z)
      turn.setFromAxisAngle(up, leaf.turn)
      matrix.compose(new THREE.Vector3(spot.x, SURFACE + 0.012 + (i % 3) * 0.002, spot.z), turn, new THREE.Vector3(leaf.size, 1, leaf.size * 0.8))
      mesh.current.setMatrixAt(i, matrix)
      mesh.current.setColorAt(i, color.set(DUCKWEED[leaf.color]))
    })
    mesh.current.instanceMatrix.needsUpdate = true
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true
    mesh.current.computeBoundingSphere()
  }, [fronds])
  // The fronds move in the shader, so the mesh never culls them by a stale bounding sphere
  return <instancedMesh ref={mesh} args={[frond, duckweedMaterial, fronds.length]} frustumCulled={false} renderOrder={1} />
}

// --- Pieces ---

/** A toon shape with its ink outline. */
function Part({ geometry = ball, color, position, scale, rotation, line = true }) {
  return (
    <group position={position} scale={scale} rotation={rotation}>
      <mesh geometry={geometry} material={toon(color)} />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

/** Keep the mesh ref separate from the timing of the next splash. */
function useRipple() {
  const mesh = useRef(null)
  const timing = useRef({ start: -99, x: 0, z: 0, size: 1 })
  return { mesh, timing }
}

const playRipple = (ripple, t, length = 1.4) => {
  const r = ripple.timing.current
  const mesh = ripple.mesh.current
  if (!mesh) return
  const grow = (t - r.start) / length
  mesh.visible = grow >= 0 && grow < 1
  if (!mesh.visible) return
  mesh.position.set(r.x, SURFACE + 0.02, r.z)
  mesh.scale.setScalar(r.size * (0.3 + grow))
  mesh.material.opacity = (1 - grow) * 0.5
}

function Ripple({ mesh }) {
  return (
    <mesh ref={mesh} geometry={ring} visible={false}>
      <meshBasicMaterial color={RIPPLE} transparent opacity={0} depthWrite={false} />
    </mesh>
  )
}

/**
 * An alligator or a crocodile, nose toward +z, belly at about y = -0.12. Its jaws, tail and feet
 * are handed back through `parts`: jaws open with `upper` and `lower` rotation, the tail sways.
 */
function Reptile({ look, parts }) {
  const set = (name) => (node) => {
    parts.current[name] = node
  }
  const { skin, belly, scute: ridge, snout } = look
  const teeth = Math.round(snout.length / 0.07)
  return (
    <group>
      {/* Long armored body */}
      <Part color={skin} position={[0, 0.045, 0]} scale={[0.36, 0.17, 0.72]} />
      <Part color={belly} position={[0, -0.065, 0.04]} scale={[0.28, 0.055, 0.54]} line={false} />
      {Array.from({ length: 7 }, (_, i) => (
        <Part key={i} geometry={scute} color={ridge} position={[0, 0.18 - i * 0.009, 0.42 - i * 0.13]} scale={[1 - i * 0.06, 0.7, 0.9]} />
      ))}
      {/* The tail sways from the hips */}
      <group ref={set('tail')} position={[0, 0.025, -0.52]}>
        <Part geometry={reptileTail} color={skin} position={[0, 0, -0.45]} />
        {[0, 1, 2, 3].map((i) => (
          <Part key={i} geometry={scute} color={ridge} position={[0, 0.17 - i * 0.018, -0.16 - i * 0.17]} scale={[0.78 - i * 0.12, 0.55, 0.72]} />
        ))}
      </group>
      {/* The head: skull and eyes fixed, both jaws hinged at the back */}
      <group position={[0, 0.055, 0.56]}>
        <Part color={skin} position={[0, 0.025, 0.06]} scale={[0.27, 0.14, 0.26]} />
        {[-1, 1].map((side) => (
          <group key={side}>
            <Part color={belly} position={[side * 0.16, 0.12, 0.045]} scale={[0.085, 0.08, 0.1]} />
            <mesh geometry={ball} material={toon(EYE)} position={[side * 0.17, 0.165, 0.075]} scale={[0.026, 0.033, 0.03]} />
            <mesh geometry={ball} material={toon('#f4d978')} position={[side * 0.177, 0.173, 0.097]} scale={0.009} />
          </group>
        ))}
        <group ref={set('upper')} position={[0, 0.005, 0.14]}>
          <Part color={skin} position={[0, 0, snout.length * 0.62]} scale={[snout.width, 0.075, snout.length]} />
          {[-1, 1].map((side) => (
            <group key={side}>
              <mesh geometry={ball} material={toon('#3c5132')} position={[side * 0.05, 0.06, snout.length * 1.5]} scale={[0.022, 0.014, 0.02]} />
              {Array.from({ length: teeth }, (_, i) => (
                <mesh key={i} geometry={tooth} material={toon(TOOTH)} rotation-x={Math.PI} position={[side * snout.width * (0.86 - i * 0.03), -0.06, snout.length * (0.2 + i * 0.16)]} />
              ))}
            </group>
          ))}
        </group>
        <group ref={set('lower')} position={[0, -0.04, 0.14]}>
          <Part color={belly} position={[0, -0.01, snout.length * 0.6]} scale={[snout.width * 0.92, 0.05, snout.length * 0.96]} />
          <mesh geometry={ball} material={toon(MOUTH)} position={[0, 0.03, snout.length * 0.55]} scale={[snout.width * 0.72, 0.012, snout.length * 0.8]} />
          {[-1, 1].map((side) =>
            Array.from({ length: teeth }, (_, i) => (
              <mesh key={`${side}-${i}`} geometry={tooth} material={toon(TOOTH)} position={[side * snout.width * (0.78 - i * 0.03), 0.045, snout.length * (0.28 + i * 0.16)]} />
            )),
          )}
        </group>
      </group>
      {/* Four splayed feet, each a ref so they can paddle and crawl */}
      {[-1, 1].flatMap((side) => [-1, 1].map((fore) => (
        <group key={`${side}-${fore}`} ref={set(`foot${side}${fore}`)} position={[side * 0.29, -0.045, fore * 0.39]} rotation-y={side * 0.28}>
          <Part color={skin} position={[side * 0.1, -0.005, fore * 0.025]} scale={[0.15, 0.055, 0.19]} />
          {[-1, 0, 1].map((toe) => (
            <Part key={toe} color={belly} position={[side * (0.18 + toe * 0.025), -0.006, fore * 0.09 + toe * 0.035]} scale={[0.055, 0.025, 0.07]} line={false} />
          ))}
        </group>
      )))}
    </group>
  )
}

/** Opens a reptile's jaws: 0 shut, 1 gaping. */
const setJaws = (parts, open) => {
  if (parts.upper) parts.upper.rotation.x = -0.55 * open
  if (parts.lower) parts.lower.rotation.x = 0.22 * open
}

/** Paddles or crawls its feet; `pace` 0 still, 1 full stride. */
const setFeet = (parts, t, pace) => {
  for (const side of [-1, 1]) {
    for (const fore of [-1, 1]) {
      const foot = parts[`foot${side}${fore}`]
      if (foot) foot.rotation.y = side * 0.28 + Math.sin(t * 6 + (side === fore ? 0 : Math.PI)) * 0.45 * pace
    }
  }
}

/**
 * The alligator: cruises the swamp low in the water, eyes and back showing and bubbles rising, and
 * when someone wades within reach it stops, swings round to face them, rises, gapes and snaps
 * twice, then sinks back and carries on.
 */
function Alligator() {
  const animal = useRef(null)
  const parts = useRef({})
  const wake = useRipple()
  const bubbles = useRipple()
  const state = useRef({ angle: 0.6, heading: 0, snapAt: -99, rested: -99 })
  useFrame(({ clock, scene }, delta) => {
    const t = clock.elapsedTime
    const s = state.current
    const group = animal.current
    if (!group) return
    const step = Math.min(delta, 0.1)
    const visitor = visitorPosition(scene, t)
    const here = onLoop(SWAMP_CENTER.x, SWAMP_CENTER.z, GATOR_LOOP.rx, GATOR_LOOP.rz, s.angle)

    // Someone in the water close by sets off a snap, at most every few seconds
    const near = visitor && visitor.y < 0.6 && visitorDistance(visitor, here.x, here.z) < GATOR_NOTICES
    if (near && t - s.snapAt > 7) s.snapAt = t
    const snapping = t - s.snapAt
    const busy = snapping < 3

    if (!busy) s.angle += step * GATOR_LOOP.speed
    const facing = busy && visitor ? Math.atan2(visitor.x - here.x, visitor.z - here.z) : here.heading
    s.heading = turnToward(s.heading, facing, step * (busy ? 5 : 2))

    // Rises for the snap, sinks back after; otherwise only eyes and ridge above the murk
    const rise = busy ? smooth(0, 0.5, snapping) * (1 - smooth(2.4, 3, snapping)) : 0
    group.position.set(here.x, -0.09 + rise * 0.13 + Math.sin(t * 1.2) * 0.012, here.z)
    group.rotation.set(-rise * 0.12, s.heading, 0)

    // Gape, then two snaps
    const p = parts.current
    let open = 0
    if (busy) {
      open = smooth(0.3, 0.9, snapping) * (1 - smooth(1.15, 1.25, snapping))
      open = Math.max(open, smooth(1.4, 1.7, snapping) * (1 - smooth(1.8, 1.9, snapping)) * 0.8)
    }
    setJaws(p, open)
    if (p.tail) p.tail.rotation.y = Math.sin(t * (busy ? 4 : 1.7)) * (busy ? 0.4 : 0.24)
    setFeet(p, t, busy ? 0.2 : 0.6)

    // Its head pushes the duckweed aside
    const head = 0.9
    STIR.uGator.value.set(here.x + Math.sin(s.heading) * head, 0, here.z + Math.cos(s.heading) * head)

    // A wake behind while it swims, a splash when it snaps, and now and then a string of bubbles
    const w = wake.timing.current
    if (busy && snapping < step * 2) Object.assign(w, { start: t, x: here.x + Math.sin(s.heading) * 0.9, z: here.z + Math.cos(s.heading) * 0.9, size: 1.3 })
    else if (!busy && t - w.start > 1.6) Object.assign(w, { start: t, x: here.x - Math.sin(s.heading) * 1.1, z: here.z - Math.cos(s.heading) * 1.1, size: 0.9 })
    playRipple(wake, t, 1.6)
    const b = bubbles.timing.current
    if (!busy && t - b.start > 3.5) Object.assign(b, { start: t, x: here.x, z: here.z, size: 0.35 })
    playRipple(bubbles, t, 0.9)
  })
  return (
    <>
      <group ref={animal}>
        <Reptile look={GATOR} parts={parts} />
      </group>
      <Ripple mesh={wake.mesh} />
      <Ripple mesh={bubbles.mesh} />
    </>
  )
}

/**
 * The crocodile: basks on the mudbank with its jaws open, as crocodiles do, and when someone
 * comes close it shuts them, turns and slides into the water, lying low with its eyes up until
 * they have been gone a while, then crawls back out.
 */
function Crocodile() {
  const animal = useRef(null)
  const parts = useRef({})
  const splash = useRipple()
  const state = useRef({ out: 0, wantOut: false, calmSince: 0, pending: false })
  const bank = world(MUDBANK.x, MUDBANK.z)
  const water = world(CROC_WATER.x, CROC_WATER.z)
  // Lying along the bank, nose toward the water
  const heading = Math.atan2(water.x - bank.x, water.z - bank.z)
  useFrame(({ clock, scene }, delta) => {
    const t = clock.elapsedTime
    const s = state.current
    const group = animal.current
    if (!group) return
    const step = Math.min(delta, 0.1)
    const visitor = visitorPosition(scene, t)
    const x = bank.x + (water.x - bank.x) * s.out
    const z = bank.z + (water.z - bank.z) * s.out
    const away = visitorDistance(visitor, x, z)

    if (away < CROC_NOTICES) {
      if (!s.wantOut) s.pending = true
      s.wantOut = true
      s.calmSince = t
    } else if (away > CROC_CALM && t - s.calmSince > 6) {
      s.wantOut = false
    }
    // Into the water quickly, back out slowly
    const before = s.out
    s.out = THREE.MathUtils.clamp(s.out + (s.wantOut ? step * 0.9 : -step * 0.22), 0, 1)
    const moving = Math.abs(s.out - before) > 1e-4

    const sink = smooth(0.45, 1, s.out)
    group.position.set(x, MUDBANK.top + 0.16 - sink * 0.39 + (moving ? Math.abs(Math.sin(t * 6)) * 0.015 : 0), z)
    group.rotation.set(0, heading + Math.sin(t * 0.25) * 0.05 * (1 - s.out), 0)

    // Gaping in the sun when settled on the bank, jaws shut while moving or in the water
    const p = parts.current
    const bask = (1 - s.out) * (moving ? 0 : 1)
    setJaws(p, bask * (0.75 + Math.sin(t * 0.4) * 0.15))
    if (p.tail) p.tail.rotation.y = moving ? Math.sin(t * 5) * 0.35 : Math.sin(t * 0.5) * 0.06
    setFeet(p, t, moving ? 1 : 0)

    // A splash where it slips into the water
    if (s.pending && s.out > 0.55) {
      s.pending = false
      Object.assign(splash.timing.current, { start: t, x: water.x, z: water.z, size: 1.6 })
    }
    playRipple(splash, t, 1.5)
  })
  return (
    <>
      <group ref={animal}>
        <Reptile look={CROC} parts={parts} />
      </group>
      <Ripple mesh={splash.mesh} />
    </>
  )
}

/** One duck, nose toward +z, floating at y = 0; ducklings are smaller and yellow. */
export function Duck({ baby = false }) {
  const body = baby ? '#ffd84a' : '#8a6a48'
  const head = baby ? '#ffe27a' : '#2f7a4a'
  return (
    <group>
      <Part color={body} position={[0, 0.08, 0]} scale={[0.15, 0.1, 0.22]} />
      <Part color={body} position={[0, 0.12, -0.18]} rotation={[0.6, 0, 0]} scale={[0.07, 0.04, 0.08]} />
      {!baby && <Part color="#f2efe6" position={[0, 0.2, 0.11]} scale={[0.072, 0.014, 0.072]} line={false} />}
      {baby && (
        <>
          <Part color={head} position={[0, 0.174, 0.116]} scale={[0.079, 0.091, 0.077]} line={false} />
          {[-1, 1].map(side => (
            <Part key={side} color="#ffec8c" position={[side * 0.118, 0.1, -0.02]} scale={[0.043, 0.051, 0.116]} rotation={[0.24, 0, 0]} line={false} />
          ))}
        </>
      )}
      <Part color={head} position={[0, 0.26, 0.15]} scale={baby ? 0.098 : 0.085} />
      <Part geometry={beak} color="#ff9f1c" position={[0, 0.245, 0.27]} scale={[1, 0.6, 1]} />
      {[-1, 1].map((side) => (
        <mesh key={side} geometry={ball} material={toon(EYE)} position={[side * (baby ? 0.07 : 0.055), 0.285, 0.21]} scale={baby ? 0.018 : 0.014} />
      ))}
    </group>
  )
}

/**
 * A duck leading three ducklings round a loop through the duckweed. They hurry along, the
 * ducklings bobbing, while someone is close.
 */
function DuckFamily() {
  const birds = useRef([])
  const state = useRef({ angle: 2, pace: 0.1 })
  useFrame(({ clock, scene }, delta) => {
    const t = clock.elapsedTime
    const s = state.current
    const step = Math.min(delta, 0.1)
    const visitor = visitorPosition(scene, t)
    const lead = onLoop(SWAMP_CENTER.x + DUCK_LOOP.x, SWAMP_CENTER.z + DUCK_LOOP.z, DUCK_LOOP.rx, DUCK_LOOP.rz, s.angle)
    const hurry = visitorDistance(visitor, lead.x, lead.z) < DUCKS_NOTICE
    s.pace += ((hurry ? 0.42 : 0.1) - s.pace) * Math.min(1, step * 2)
    s.angle += step * s.pace
    birds.current.forEach((bird, i) => {
      if (!bird) return
      const spot = onLoop(SWAMP_CENTER.x + DUCK_LOOP.x, SWAMP_CENTER.z + DUCK_LOOP.z, DUCK_LOOP.rx, DUCK_LOOP.rz, s.angle - i * 0.17)
      const bob = Math.sin(t * (hurry ? 9 : 2.4) + i * 1.3) * (i ? 0.018 : 0.01)
      bird.position.set(spot.x, SURFACE - 0.03 + bob, spot.z)
      bird.rotation.set(0, spot.heading, Math.sin(t * 1.7 + i) * 0.06)
    })
  })
  return [0, 1, 2, 3].map((i) => (
    <group key={i} ref={(node) => { birds.current[i] = node }} scale={i ? 0.55 : 1}>
      <Duck baby={i > 0} />
    </group>
  ))
}

/** The frog: croaks on its pad, and hops in an arc to the next pad when someone steps up. */
function Frog() {
  const frog = useRef(null)
  const throat = useRef(null)
  const state = useRef({ pad: 0, from: 0, hopAt: -99 })
  const padAt = (index) => {
    const [x, z] = PADS[FROG_PADS[index % FROG_PADS.length]]
    return world(x, z)
  }
  useFrame(({ clock, scene }) => {
    const t = clock.elapsedTime
    const s = state.current
    if (!frog.current) return
    const visitor = visitorPosition(scene, t)
    const sitting = padAt(s.pad)
    if (t - s.hopAt > 1.2 && visitorDistance(visitor, sitting.x, sitting.z) < FROG_NOTICES) {
      s.from = s.pad
      s.pad = (s.pad + 1) % FROG_PADS.length
      s.hopAt = t
    }
    const hop = Math.min(1, (t - s.hopAt) / 0.9)
    const from = padAt(s.from)
    const to = padAt(s.pad)
    const x = from.x + (to.x - from.x) * hop
    const z = from.z + (to.z - from.z) * hop
    frog.current.position.set(x, SURFACE + 0.04 + Math.sin(hop * Math.PI) * 0.35, z)
    frog.current.rotation.y = hop < 1 ? Math.atan2(to.x - from.x, to.z - from.z) : Math.atan2(to.x - from.x, to.z - from.z) + Math.sin(t * 0.3) * 0.4
    frog.current.scale.y = hop < 1 ? 1.15 : 1
    // Croaks a few times every few seconds, its throat swelling
    const croak = (t % 4.5) < 1.2 ? Math.max(0, Math.sin(t * 14)) : 0
    if (throat.current) throat.current.scale.setScalar(0.05 + croak * 0.05)
  })
  return (
    <group ref={frog}>
      <Part color="#5fa83a" position={[0, 0.07, 0]} scale={[0.1, 0.07, 0.12]} />
      {[-1, 1].map((side) => (
        <group key={side}>
          <Part color="#5fa83a" position={[side * 0.065, 0.13, 0.06]} scale={0.04} />
          <mesh geometry={ball} material={toon(EYE)} position={[side * 0.07, 0.15, 0.085]} scale={0.018} />
          <Part color="#4c8a2e" position={[side * 0.11, 0.03, -0.05]} scale={[0.04, 0.03, 0.09]} />
        </group>
      ))}
      <mesh ref={throat} geometry={ball} material={toon('#d9e88a')} position={[0, 0.05, 0.11]} scale={0.05} />
    </group>
  )
}

/** The rowboat tied to a post at the swamp's edge, rocking a little. */
function Rowboat() {
  const boat = useRef(null)
  const spot = world(BOAT.x, BOAT.z)
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    if (!boat.current) return
    boat.current.position.y = SURFACE + 0.12 + Math.sin(t * 1.1) * 0.02
    boat.current.rotation.set(Math.sin(t * 0.9) * 0.03, BOAT.turn + Math.sin(t * 0.25) * 0.08, Math.sin(t * 1.3) * 0.04)
  })
  return (
    <>
      <group ref={boat} position={[spot.x, SURFACE + 0.12, spot.z]}>
        <Part geometry={hull} color="#e0773a" scale={[0.5, 0.3, 1.15]} />
        <Part geometry={hull} color="#f4ede0" position={[0, 0.0, 0]} scale={[0.51, 0.08, 1.16]} line={false} />
        <mesh geometry={floor} material={toon('#a8693a')} position={[0, -0.02, 0]} scale={[0.44, 1, 1.06]} />
        {[-0.35, 0.3].map((z) => (
          <Part key={z} geometry={ball} color="#c98548" position={[0, 0.0, z]} scale={[0.42, 0.025, 0.09]} />
        ))}
        {[-1, 1].map((side) => (
          <Part key={side} geometry={oar} color="#d9a362" position={[side * 0.5, 0.02, 0.05]} rotation={[Math.PI / 2 - 0.1, 0, side * 0.35]} />
        ))}
      </group>
      <Part geometry={post} color="#6b4a2e" position={[spot.x - 0.9, 0.3, spot.z - 0.7]} scale={[1, 0.9, 1]} />
    </>
  )
}

/** The water, its plants and the mudbank. */
function SwampPlants() {
  const ripples = useRef([])
  useFrame(({ clock }) => {
    const time = clock.elapsedTime
    ripples.current.forEach((ripple, index) => {
      if (!ripple) return
      const phase = (time * 0.22 + index * 0.31) % 1
      ripple.scale.setScalar(0.35 + phase * 0.75)
      ripple.material.opacity = (1 - phase) * 0.16
    })
  })
  return (
    <group position={[SWAMP_CENTER.x, SURFACE, SWAMP_CENTER.z]}>
      <mesh geometry={swampShape} material={murkMaterial} renderOrder={0} />
      {/* The mudbank, wet and darker where the water laps it */}
      <Part color={MUD_WET} position={[MUDBANK.x, -0.03, MUDBANK.z]} scale={[MUDBANK.rx * 1.08, 0.09, MUDBANK.rz * 1.15]} line={false} />
      <Part color={MUD} position={[MUDBANK.x, 0, MUDBANK.z]} scale={[MUDBANK.rx, MUDBANK.top, MUDBANK.rz]} />
      {PADS.map(([x, z, size], i) => (
        <group key={`pad-${i}`} position={[x, 0.028 + (i % 2) * 0.008, z]} rotation-y={i * 1.31} scale={size}>
          <mesh geometry={lilyPad} material={toon(PAD_COLORS[i % 2], { side: THREE.DoubleSide })} />
          {FLOWERS.includes(i) ? (
            <group position={[0.18, 0.04, 0.05]}>
              {Array.from({ length: 6 }, (_, k) => (
                <mesh key={k} geometry={petal} material={toon(k % 2 ? '#ff9ec7' : '#ffc2dc')} rotation={[0.9, (k / 6) * Math.PI * 2, 0]} position={[Math.sin((k / 6) * Math.PI * 2) * 0.05, 0.05, Math.cos((k / 6) * Math.PI * 2) * 0.05]} />
              ))}
              <mesh geometry={ball} material={toon('#ffd84a')} position={[0, 0.06, 0]} scale={0.04} />
            </group>
          ) : (
            <mesh geometry={ball} material={toon('#d8c879')} position={[0, 0.012, 0]} scale={[0.045, 0.018, 0.045]} />
          )}
        </group>
      ))}
      {REEDS.map(([x, z, turn], i) => (
        <group key={`reed-${i}`} position={[x, 0.02, z]} rotation-y={turn} scale={0.75 + (i % 3) * 0.14}>
          <Part geometry={reedStem} color="#637c3f" position={[0, 0.36, 0]} />
          <Part geometry={reedHead} color="#795638" position={[0, 0.8, 0]} />
          {[-1, 1].map((side) => (
            <Part key={side} geometry={reedLeaf} color="#557846" position={[side * 0.1, 0.3, 0]} rotation={[0, 0, side * -0.28]} />
          ))}
        </group>
      ))}
      {[[-2.2, -0.2], [2.2, 0.2], [-0.4, -2.6]].map(([x, z], i) => (
        <mesh key={i} ref={(node) => { ripples.current[i] = node }} geometry={ring} position={[x, 0.038, z]}>
          <meshBasicMaterial color={RIPPLE} transparent opacity={0.12} depthWrite={false} />
        </mesh>
      ))}
    </group>
  )
}

/** Keeps the duckweed's idea of where the visitor is up to date. */
function StirFollower() {
  useFrame(({ clock, scene }) => {
    const visitor = visitorPosition(scene, clock.elapsedTime)
    if (visitor) STIR.uVisitor.value.copy(visitor)
    else STIR.uVisitor.value.set(0, 99, 0)
  })
  return null
}

export default function Swamp() {
  return (
    <>
      <StirFollower />
      <SwampPlants />
      <Duckweed />
      <Rowboat />
      <DuckFamily />
      <Frog />
      <Alligator />
      <Crocodile />
    </>
  )
}
