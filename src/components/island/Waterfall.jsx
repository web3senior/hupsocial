'use client'

/**
 * @file components/island/Waterfall.jsx
 * @description The waterfall against the volcano's foot (terrain FALLS), in the island's toon look: a cliff
 * of stacked round boulders with moss on their tops, water streaming off its lip in a sheet that
 * bows out as it falls, white foam churning where it lands, and a stone-rimmed pool rippling out
 * from the splash, with lily pads, frogs and fish (PondLife). Built in its own frame: the pool's middle on the ground, +z toward where
 * visitors arrive. The pool sits on a level terrace cut into the volcano's foot (terrain), and
 * spills over its front into a stream that runs down to the east beach.
 */

import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { FALLS, STREAM, STREAM_WIDTH, bankHeightAt, fallsPoolY, heightAt } from './terrain'
import { PALETTE, gradientMap, outline, toon } from './toon'
import { SEA_UNIFORMS } from './daylight'
import PondLife from './PondLife'

// --- Layout, in the waterfall's own frame ---

const POOL_RADIUS = 3.4
// Where the water leaves the lip, and where it meets the pool (z only; the pool sets its height)
const LIP = { y: 5.25, z: -3.2 }
const SPLASH_Z = -1.7
const SHEET_TOP_WIDTH = 1.4
const SHEET_BOTTOM_WIDTH = 2.0
// Warm brown-grey stone, like a riverbank's, and soft moss
const STONE = '#b3a296'
const MOSS_GREEN = '#6aa84f'

// The cliff: [x, y, z, width, height, depth], boulders stacked so the face leans back as it rises,
// with a gap between the two on top for the water to run through
const CLIFF = [
  [-2.2, 0.9, -3.6, 1.9, 1.6, 1.7],
  [0, 0.8, -4.0, 2.1, 1.5, 1.8],
  [2.3, 0.9, -3.5, 1.8, 1.7, 1.6],
  [-1.6, 2.6, -3.9, 1.6, 1.4, 1.5],
  [1.6, 2.7, -3.8, 1.5, 1.5, 1.5],
  [0, 2.5, -4.4, 1.4, 1.3, 1.4],
  [-1.2, 4.1, -4.2, 1.3, 1.2, 1.3],
  [1.2, 4.2, -4.1, 1.25, 1.2, 1.25],
  [0, 3.9, -4.8, 1.2, 1.2, 1.2],
  [-0.95, 5.3, -4.4, 0.9, 0.7, 1.0],
  [0.95, 5.35, -4.3, 0.9, 0.7, 1.0],
  [-3.4, 0.5, -2.3, 1.1, 0.9, 1.0],
  [3.5, 0.5, -2.2, 1.0, 0.8, 1.0],
  [-3.0, 1.8, -3.0, 1.1, 1.0, 1.0],
  [3.1, 2.0, -2.9, 1.0, 1.0, 1.0],
]
// Moss on the boulders' tops, soft round clumps: [x, y, z, width, depth]
const MOSS = [
  [-1.2, 5.05, -4.2, 1.0, 1.0],
  [1.2, 5.15, -4.1, 0.95, 0.95],
  [-3.0, 2.65, -3.0, 0.85, 0.8],
  [3.1, 2.85, -2.9, 0.8, 0.8],
  [-3.4, 1.25, -2.3, 0.8, 0.75],
  [-1.6, 3.8, -3.9, 1.1, 1.0],
  [1.6, 3.95, -3.8, 1.0, 1.0],
]
// Enough stones that their edges touch all the way round, so no water shows past the rim
const RIM_ROCKS = 30
const FOAM = 6

// --- Water shading ---

const NOISE = /* glsl */ `
  float fallHash(vec2 p) {
    // Sine-free: sin() of the large inputs a long stay builds up loses precision on many GPUs and
    // the noise turns blocky and steppy
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float fallNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(fallHash(i), fallHash(i + vec2(1.0, 0.0)), f.x), mix(fallHash(i + vec2(0.0, 1.0)), fallHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`

/** A toon material for the water, its colour worked out per pixel by `fragment` (which sets `water` and `alpha`). */
function waterMaterial(key, fragment, glow = 0.3) {
  const material = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: gradientMap(), transparent: true, side: THREE.DoubleSide, depthWrite: false })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: SEA_UNIFORMS.uTime, uShallow: SEA_UNIFORMS.uShallow, uFoam: SEA_UNIFORMS.uFoam })
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec2 vWaterUv;\nvarying vec3 vWaterLocal;\nvoid main() {\n  vWaterUv = uv;\n  vWaterLocal = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform float uTime;\nuniform vec3 uShallow;\nuniform vec3 uFoam;\nvarying vec2 vWaterUv;\nvarying vec3 vWaterLocal;\n${NOISE}\nvoid main() {`)
      // Water gives back some light of its own, so it stays bright in shade and at dusk
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n{\n  vec3 water;\n  float alpha;\n${fragment}\n  diffuseColor.rgb = water;\n  diffuseColor.a = alpha;\n  totalEmissiveRadiance += water * ${glow.toFixed(2)};\n}`,
      )
  }
  material.customProgramCacheKey = () => key
  return material
}

// The falling sheet: streaks racing down (u across, v from the lip down), whiter toward the foot,
// fading out at the edges
const SHEET_FRAGMENT = /* glsl */ `
  vec2 uv = vWaterUv;
  float streak = fallNoise(vec2(uv.x * 11.0, uv.y * 2.2 - uTime * 3.2)) * 0.65 + fallNoise(vec2(uv.x * 23.0, uv.y * 4.0 - uTime * 4.6)) * 0.35;
  float white = smoothstep(0.52, 0.7, streak) + smoothstep(0.75, 1.0, uv.y) * 0.6;
  water = mix(uShallow * 1.08, uFoam, clamp(white, 0.0, 1.0));
  alpha = (0.82 + 0.18 * white) * smoothstep(0.0, 0.14, uv.x) * smoothstep(1.0, 0.86, uv.x);
`

// The stream on top running to the lip (v toward the lip)
const STREAM_FRAGMENT = /* glsl */ `
  vec2 uv = vWaterUv;
  float streak = fallNoise(vec2(uv.x * 8.0, uv.y * 3.0 - uTime * 1.6));
  water = mix(uShallow, uFoam, smoothstep(0.62, 0.8, streak) * 0.8);
  alpha = 0.9 * smoothstep(0.0, 0.18, uv.x) * smoothstep(1.0, 0.82, uv.x);
`

// The pool: deeper blue in the middle, rings running out from the splash, foam right under it
const POOL_FRAGMENT = /* glsl */ `
  vec2 p = vWaterLocal.xz;
  vec2 splash = vec2(0.0, SPLASH_Z);
  float d = distance(p, splash);
  float rings = smoothstep(0.78, 0.95, 0.5 + 0.5 * sin(d * 6.5 - uTime * 4.0)) * (1.0 - smoothstep(0.4, 2.6, d));
  float deep = 1.0 - smoothstep(0.0, POOL_RADIUS, length(p));
  float froth = (1.0 - smoothstep(0.35, 0.9, d)) * (0.6 + 0.4 * fallNoise(p * 4.0 + uTime * 2.0));
  water = mix(uShallow * vec3(0.8, 0.95, 0.9), uShallow * vec3(0.45, 0.68, 0.75), deep * 0.7);
  water = mix(water, uFoam, clamp(rings * 0.5 + froth, 0.0, 1.0));
  // See-through enough to watch the fish under it, milkier where it froths
  alpha = 0.66 + 0.3 * clamp(rings * 0.5 + froth, 0.0, 1.0);
`

// --- Geometry ---

/** The sheet: a strip from the lip to the pool, bowing out as it falls and widening toward the foot. */
function sheetGeometry(poolY) {
  const rows = 24
  const positions = []
  const uvs = []
  const index = []
  for (let r = 0; r <= rows; r++) {
    const v = r / rows
    const y = LIP.y - (LIP.y - poolY) * v
    const z = LIP.z + (SPLASH_Z - LIP.z) * Math.sqrt(v)
    const half = (SHEET_TOP_WIDTH + (SHEET_BOTTOM_WIDTH - SHEET_TOP_WIDTH) * v) / 2
    for (const u of [0, 1]) {
      positions.push((u - 0.5) * 2 * half, y, z)
      uvs.push(u, v)
    }
    if (r < rows) {
      const a = r * 2
      index.push(a, a + 1, a + 3, a, a + 3, a + 2)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/** The stream on the cliff top: a flat strip running back from the lip between the top boulders. */
function streamGeometry() {
  const plane = new THREE.PlaneGeometry(0.9, 1.9)
  plane.rotateX(-Math.PI / 2)
  plane.translate(0, LIP.y - 0.03, LIP.z - 0.95)
  return plane
}

/** The pool's surface, flat in its frame (local position xz is what the shader reads). */
function poolGeometry(poolY) {
  const disk = new THREE.CircleGeometry(POOL_RADIUS, 48)
  disk.rotateX(-Math.PI / 2)
  disk.translate(0, poolY, 0)
  return disk
}

/** The pool's bed, a deep teal disc just over the ground, for the water to look deep over. */
function bedGeometry(bedY) {
  const disk = new THREE.CircleGeometry(POOL_RADIUS + 0.1, 48)
  disk.rotateX(-Math.PI / 2)
  disk.translate(0, bedY, 0)
  return disk
}

// --- Pieces ---

const matrixOf = ([x, y, z], [sx, sy, sz], turn = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(sx, sy, sz))

/** Instanced round shapes in one colour, with their ink outline. */
function Boulders({ matrices, color, line = true }) {
  const geometry = useMemo(() => new THREE.SphereGeometry(1, 14, 10), [])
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
  useLayoutEffect(() => () => geometry.dispose(), [geometry])
  return (
    <>
      <instancedMesh ref={body} args={[geometry, toon(color), matrices.length]} castShadow receiveShadow />
      {line && <instancedMesh ref={hull} args={[geometry, outline(color), matrices.length]} />}
    </>
  )
}

/** White foam churning at the foot of the fall: puffs swelling and shrinking out of step. */
function Foam({ poolY }) {
  const puffs = useRef([])
  const spots = useMemo(
    () =>
      Array.from({ length: FOAM }, (_, i) => {
        const angle = (i / FOAM) * Math.PI * 2
        return { x: Math.cos(angle) * 0.45, z: SPLASH_Z + Math.sin(angle) * 0.3, size: 0.32 + (i % 3) * 0.08, phase: i * 1.7 }
      }),
    [],
  )
  useFrame(() => {
    const time = SEA_UNIFORMS.uTime.value
    spots.forEach((spot, i) => {
      const puff = puffs.current[i]
      if (!puff) return
      const swell = spot.size * (0.8 + 0.3 * Math.sin(time * 5 + spot.phase))
      puff.scale.set(swell, swell * 0.7, swell)
    })
  })
  return spots.map((spot, i) => (
    <mesh key={i} ref={(mesh) => (puffs.current[i] = mesh)} position={[spot.x, poolY + 0.05, spot.z]} material={toon(PALETTE.foam)}>
      <icosahedronGeometry args={[1, 1]} />
    </mesh>
  ))
}

// --- The creek: the pool spilling down to the beach ---

// The creek: bright shallow water over its sandy bed, darker down its middle, ripples racing
// downstream (v runs along it, in metres / 4), white where it laps its banks (u across, 0 to 1)
const CREEK_FRAGMENT = /* glsl */ `
  vec2 uv = vWaterUv;
  float across = abs(uv.x - 0.5) * 2.0;
  float flow = fallNoise(vec2(uv.x * 6.0, uv.y * 5.0 - uTime * 1.4)) * 0.6 + fallNoise(vec2(uv.x * 14.0 + 3.0, uv.y * 11.0 - uTime * 2.3)) * 0.4;
  float glint = smoothstep(0.68, 0.82, flow);
  float bank = smoothstep(0.62, 0.92, across) * (0.55 + 0.45 * fallNoise(vec2(uv.y * 9.0 - uTime * 0.8, uv.x * 3.0)));
  water = mix(uShallow * vec3(0.92, 1.02, 1.0), uShallow * vec3(0.5, 0.74, 0.82), (1.0 - across) * 0.65);
  water = mix(water, uFoam, clamp(glint * 0.55 + bank * 0.8, 0.0, 1.0));
  // Clear enough to see the bed through, misting white at the banks, fading into them at the very edge
  alpha = (0.62 + 0.3 * clamp(glint * 0.5 + bank, 0.0, 1.0)) * smoothstep(1.0, 0.94, across);
`

// The creek's ribbon reaches a little up its banks, so its edge tucks under the grass
const CREEK_HALF = STREAM_WIDTH / 2 + 0.55

/** A ribbon laid along the creek's line (terrain STREAM), its surface just under the banks. */
function creekGeometry() {
  const positions = []
  const uvs = []
  const index = []
  let along = 0
  STREAM.forEach((point, i) => {
    const next = STREAM[Math.min(i + 1, STREAM.length - 1)]
    const back = STREAM[Math.max(i - 1, 0)]
    const dx = next.x - back.x
    const dz = next.z - back.z
    const length = Math.hypot(dx, dz) || 1
    const sideX = (-dz / length) * CREEK_HALF
    const sideZ = (dx / length) * CREEK_HALF
    if (i > 0) along += Math.hypot(point.x - STREAM[i - 1].x, point.z - STREAM[i - 1].z)
    // A little under the lower bank, so the water lies in its bed; never under the sea
    const bank = Math.min(bankHeightAt(point.x, point.z), bankHeightAt(point.x + sideX * 0.6, point.z + sideZ * 0.6), bankHeightAt(point.x - sideX * 0.6, point.z - sideZ * 0.6))
    const y = Math.max(0.02, bank - 0.12)
    positions.push(point.x + sideX, y, point.z + sideZ, point.x - sideX, y, point.z - sideZ)
    uvs.push(0, along / 4, 1, along / 4)
    if (i < STREAM.length - 1) {
      const k = i * 2
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3)
    }
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/**
 * Pebbles along both banks and a few rocks breaking the water, laid from a fixed seed so every
 * visitor sees the same creek. Each is a matrix for Boulders.
 */
function creekStones() {
  let seed = 20261215
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  const banks = []
  const midstream = []
  let walked = 0
  for (let i = 1; i < STREAM.length; i++) {
    const a = STREAM[i - 1]
    const b = STREAM[i]
    const length = Math.hypot(b.x - a.x, b.z - a.z) || 1
    walked += length
    // Out past the beach the creek runs into the sea: no stones there
    if (bankHeightAt(b.x, b.z) < 0.15) break
    const nx = -(b.z - a.z) / length
    const nz = (b.x - a.x) / length
    // A few pebbles each side every metre or so, clustered unevenly along the waterline
    for (const side of [-1, 1]) {
      const count = random() < 0.35 ? 2 : 1
      for (let k = 0; k < count; k++) {
        const out = STREAM_WIDTH / 2 + 0.05 + random() * 0.55
        const t = random()
        const x = a.x + (b.x - a.x) * t + nx * side * out
        const z = a.z + (b.z - a.z) * t + nz * side * out
        const size = 0.09 + random() * 0.16
        banks.push(matrixOf([x, heightAt(x, z) + size * 0.25, z], [size * 1.3, size * 0.7, size], random() * Math.PI))
      }
    }
    // Every few metres, a bigger rock in the water itself
    if (walked > 4.5 && random() < 0.5) {
      walked = 0
      const off = (random() - 0.5) * STREAM_WIDTH * 0.6
      const x = b.x + nx * off
      const z = b.z + nz * off
      const size = 0.22 + random() * 0.18
      midstream.push(matrixOf([x, heightAt(x, z) + size * 0.55, z], [size * 1.3, size, size * 1.1], random() * Math.PI))
    }
  }
  return { banks, midstream }
}

function Creek() {
  const geometry = useMemo(() => creekGeometry(), [])
  const material = useMemo(() => waterMaterial('hup-creek', CREEK_FRAGMENT, 0.35), [])
  const stones = useMemo(() => creekStones(), [])
  useLayoutEffect(
    () => () => {
      geometry.dispose()
      material.dispose()
    },
    [geometry, material],
  )
  return (
    <>
      <Boulders matrices={stones.banks} color="#a89b90" />
      <Boulders matrices={stones.midstream} color={STONE} />
      <mesh geometry={geometry} material={material} renderOrder={1} />
    </>
  )
}

export default function Waterfall() {
  const ground = useMemo(() => heightAt(FALLS.x, FALLS.z), [])
  const built = useMemo(() => {
    const cos = Math.cos(FALLS.facing)
    const sin = Math.sin(FALLS.facing)
    // The ground under a point of the waterfall's frame, relative to the pool's middle, in the
    // frame's own (unscaled) units: the whole waterfall is drawn FALLS.scale times life size
    const S = FALLS.scale
    const groundAt = (x, z) => (heightAt(FALLS.x + (x * cos + z * sin) * S, FALLS.z + (-x * sin + z * cos) * S) - ground) / S
    // The water stands just over the highest ground under the pool, so none shows through
    let highest = -Infinity
    for (let k = 0; k < 24; k++) {
      const angle = (k / 24) * Math.PI * 2
      for (const r of [0, 1.2, POOL_RADIUS + 0.2]) highest = Math.max(highest, groundAt(Math.cos(angle) * r, Math.sin(angle) * r))
    }
    // The bed lies just over the highest ground, and the water deep enough over it for fish
    const bedY = highest + 0.03
    // The water's level, as terrain keeps it for everyone (fishing floats its bobber there)
    const poolY = (fallsPoolY() - ground) / S
    // Low stones round the edge, uneven in size, standing a little over the water
    const rimSpots = Array.from({ length: RIM_ROCKS }, (_, i) => {
      const angle = (i / RIM_ROCKS) * Math.PI * 2 + Math.sin(i * 2.3) * 0.06
      const size = 0.4 + ((i * 7) % 5) * 0.04
      return { x: Math.cos(angle) * (POOL_RADIUS + 0.12), y: poolY - 0.12 + size * 0.2, z: Math.sin(angle) * (POOL_RADIUS + 0.12), size, angle }
    })
    const rim = rimSpots.map(({ x, y, z, size, angle }) => matrixOf([x, y, z], [size * 1.25, size * 0.8, size], angle))
    // Every third stone on the open side (away from the cliff) is a perch a frog can sit on
    const stones = rimSpots.filter((spot, i) => spot.z > -1 && i % 3 === 0).map(({ x, y, z, size }) => ({ x, y: y + size * 0.78, z }))
    return {
      stones,
      bedY,
      poolY,
      cliff: CLIFF.map(([x, y, z, w, h, d], i) => matrixOf([x, y + groundAt(x, z) * 0.5, z], [w, h, d], i * 0.9)),
      moss: MOSS.map(([x, y, z, w, d]) => matrixOf([x, y + 0.05 + groundAt(x, z) * 0.5, z], [w * 0.85, 0.42, d * 0.85])),
      rim,
    }
  }, [ground])
  const water = useMemo(
    () => ({
      sheet: sheetGeometry(built.poolY),
      stream: streamGeometry(),
      pool: poolGeometry(built.poolY),
      bed: bedGeometry(built.bedY),
      sheetMaterial: waterMaterial('hup-falls-sheet', SHEET_FRAGMENT, 0.45),
      streamMaterial: waterMaterial('hup-falls-stream', STREAM_FRAGMENT),
      poolMaterial: waterMaterial('hup-falls-pool', POOL_FRAGMENT.replace('SPLASH_Z', SPLASH_Z.toFixed(2)).replace('POOL_RADIUS', POOL_RADIUS.toFixed(2))),
    }),
    [built.poolY, built.bedY],
  )
  useLayoutEffect(
    () => () => {
      for (const item of Object.values(water)) item.dispose()
    },
    [water],
  )
  return (
    <>
      <Creek />
      <group position={[FALLS.x, ground, FALLS.z]} rotation-y={FALLS.facing} scale={FALLS.scale}>
        <Boulders matrices={built.cliff} color={STONE} />
        <Boulders matrices={built.rim} color={STONE} />
        <Boulders matrices={built.moss} color={MOSS_GREEN} />
        <mesh geometry={water.bed} material={toon('#2f8a8f')} receiveShadow />
        <PondLife poolY={built.poolY} stones={built.stones} />
        <mesh geometry={water.pool} material={water.poolMaterial} renderOrder={1} />
        <mesh geometry={water.stream} material={water.streamMaterial} renderOrder={1} />
        <mesh geometry={water.sheet} material={water.sheetMaterial} renderOrder={2} />
        <Foam poolY={built.poolY} />
      </group>
    </>
  )
}
