'use client'

/**
 * @file components/island/Waterfall.jsx
 * @description The spring above the volcano's marsh cascades over ledges
 * into a green pool of lilies, frogs and duckweed. The pool spills down to
 * the east beach. Local +z faces visitors approaching from the trail.
 */

import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CREEK_FADE_START, CREEK_OUTLET, FALLS, STREAM, STREAM_WIDTH, bankHeightAt, creekSurface, fallsPoolY, heightAt } from './terrain'
import { gradientMap, toon } from './toon'
import { POOL_RADIUS, SPLASH_Z, duckweedTexture, marshBank } from './marshModels'
import { outcrop } from './sceneryModels'
import { SEA_UNIFORMS } from './daylight'
import PondLife from './PondLife'

// --- Layout, in the waterfall's own frame ---

// Where the water leaves the lip, and where it meets the pool (z only; the pool sets its height)
const LIP = { y: 5.85, z: -3.08 }
const SHEET_TOP_WIDTH = 1.95
const SHEET_BOTTOM_WIDTH = 2.86
const STONE = '#f1ded3'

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
function waterMaterial(key, fragment, glow = 0.3, leaves = null) {
  const material = new THREE.MeshToonMaterial({ color: '#ffffff', gradientMap: gradientMap(), transparent: true, side: THREE.DoubleSide, depthWrite: false })
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: SEA_UNIFORMS.uTime, uShallow: SEA_UNIFORMS.uShallow, uFoam: SEA_UNIFORMS.uFoam })
    if (leaves) shader.uniforms.uLeaves = { value: leaves }
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec2 vWaterUv;\nvarying vec3 vWaterLocal;\nvoid main() {\n  vWaterUv = uv;\n  vWaterLocal = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform float uTime;\nuniform sampler2D uLeaves;\nuniform vec3 uShallow;\nuniform vec3 uFoam;\nvarying vec2 vWaterUv;\nvarying vec3 vWaterLocal;\n${NOISE}\nvoid main() {`)
      // Water gives back some light of its own, so it stays bright in shade and at dusk
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n{\n  vec3 water;\n  float alpha;\n${fragment}\n  diffuseColor.rgb = water;\n  diffuseColor.a = alpha;\n  totalEmissiveRadiance += water * ${glow.toFixed(2)};\n}`,
      )
  }
  material.customProgramCacheKey = () => key
  return material
}

// The folds separate as the water accelerates. The two outer strands break
// away from the curtain and leave glimpses of the rock and door behind it.
const SHEET_FRAGMENT = /* glsl */ `
  vec2 uv = vWaterUv;
  float travel = (sqrt(uv.y + 0.045) - 0.212) * 1.235;
  uv.x += 0.016 * sin(uv.x * 17.0 + travel * 4.7) * travel;
  float fold = fallNoise(vec2(uv.x * 13.0, travel * 0.63 - uTime * 0.26));
  float thread = fallNoise(vec2(uv.x * 35.0 + fold * 0.75, travel * 3.2 - uTime * 2.45));
  float run = fallNoise(vec2(uv.x * 11.0, travel * 6.0 - uTime * 4.1));
  float side = abs(uv.x - 0.5);
  float split = smoothstep(0.06, 0.76, uv.y) * (1.0 - smoothstep(0.003, 0.023, abs(side - 0.386 + 0.018 * fold)));
  float edge = 1.0 - smoothstep(0.447, 0.486, side + (fold - 0.5) * 0.035 + (run - 0.5) * travel * 0.049);
  float white = smoothstep(0.49, 0.9, thread * 0.44 + fold * 0.36 + run * 0.2);
  white += 0.48 * (1.0 - smoothstep(0.0, 0.087, uv.y)) + 0.66 * smoothstep(0.79, 1.03, uv.y + run * 0.051);
  white += 0.27 * smoothstep(0.35, 0.46, side);
  vec3 jade = uShallow * vec3(0.28, 0.89, 0.86);
  water = mix(jade, uFoam * vec3(0.75, 1.0, 0.94), clamp(0.06 + white, 0.0, 1.0));
  alpha = min(1.0, mix(0.96, 0.62, smoothstep(0.35, 0.8, uv.y)) + 0.32 * white) * edge * (1.0 - 0.89 * split);
`

// The water clears as it tumbles from the dark pool into the shallow creek.
const OUTLET_FRAGMENT = /* glsl */ `
  vec2 uv = vWaterUv;
  float flow = fallNoise(vec2(uv.x * 8.0, uv.y * 1.8 - uTime * 2.2));
  float air = smoothstep(0.19, 0.95, uv.y);
  float foam = 0.6 * smoothstep(0.55, 0.92, flow) + 0.26 * air;
  water = mix(vec3(0.056, 0.21, 0.138), uShallow * vec3(0.79, 0.9, 0.88), air);
  water = mix(water, uFoam, foam * smoothstep(0.07, 0.52, uv.y));
  alpha = smoothstep(0.0, 0.12, uv.y) * (1.0 - smoothstep(0.39, 0.5, abs(uv.x - 0.5)));
`

// The stream on top running to the lip (v toward the lip)
const STREAM_FRAGMENT = /* glsl */ `
  vec2 uv = vWaterUv;
  float streak = fallNoise(vec2(uv.x * 8.0, uv.y * 3.0 - uTime * 1.6));
  float sides = smoothstep(0.35, 0.5, abs(uv.x - 0.5)) * (0.25 + 0.7 * streak);
  float ripples = fallNoise(vec2(uv.x * 23.0, uv.y * 5.0 - uTime * 2.4));
  water = mix(uShallow * vec3(0.47, 0.87, 0.98), uFoam, clamp(smoothstep(0.55, 0.83, streak) * 0.68 + sides + smoothstep(0.87, 1.0, uv.y) + ripples * 0.23, 0.0, 1.0));
  alpha = 0.95 * (1.0 - smoothstep(0.43, 0.5, abs(uv.x - 0.5)));
`

// World-anchored rafts of duckweed on still green water. The individual
// leaves blend into a wash of green before they become subpixel speckles.
const POOL_FRAGMENT = /* glsl */ `
  vec2 p = vWaterLocal.xz;
  vec2 offset = p - vec2(0.0, ${SPLASH_Z.toFixed(2)});
  float splash = length(offset * vec2(0.65, 1.08));
  float bank = length(p) / ${POOL_RADIUS.toFixed(2)};
  float shade = fallNoise(p * 0.76 + 4.5);
  float raft = 0.8 * fallNoise(p * 1.5 - 1.2) + 0.2 * fallNoise(p * 5.3);
  float coverage = smoothstep(0.42, 0.65, raft + 0.39 * (bank - 0.62));
  coverage *= smoothstep(0.26, 0.63, bank) * smoothstep(0.72, 1.37, splash);
  vec2 leaves = texture2D(uLeaves, p * 0.51).rg;
  float carpet = leaves.r * coverage;
  vec3 duckweed = mix(vec3(0.075, 0.24, 0.018), vec3(0.42, 0.68, 0.056), leaves.g);
  vec3 deep = vec3(0.009, 0.094, 0.077);
  vec3 moss = vec3(0.105, 0.25, 0.066);
  vec3 tint = mix(deep, moss, 0.4 * shade + 0.52 * smoothstep(0.52, 1.0, bank));
  tint = mix(tint, vec3(0.035, 0.35, 0.29), 1.0 - smoothstep(0.32, 1.95, splash));
  tint = mix(tint, duckweed, min(1.0, carpet + 0.16 * coverage));
  float eddy = fallNoise(p * 3.4 + uTime * 0.24);
  float rings = 0.5 + 0.5 * sin((splash + 0.12 * eddy) * 13.0 - uTime * 3.8);
  float wake = smoothstep(0.73, 1.0, rings) * (1.0 - smoothstep(0.4, 1.85, splash));
  float bubbles = fallNoise(p * 8.0 - uTime * 1.1);
  float froth = (1.0 - smoothstep(0.25, 0.86, splash + (eddy - 0.5) * 0.38)) * (0.5 + 0.49 * bubbles);
  float shimmer = fallNoise(vec2(p.x * 1.9, p.y * 10.0) + uTime * 0.31);
  float glint = smoothstep(0.76, 0.92, shimmer) * (1.0 - coverage) * (1.0 - smoothstep(0.68, 0.95, bank));
  float foam = clamp(froth + wake * 0.23 + 0.07 * glint, 0.0, 1.0);
  water = mix(tint * mix(vec3(1.0), uFoam, 0.56), uFoam * vec3(0.74, 1.0, 0.92), foam);
  alpha = min(1.0, 0.68 + 0.31 * (foam + carpet));
`

// --- Geometry ---

/** Bowed and fluted across its width, with a matching row of vertices at the lip. */
function sheetGeometry(poolY) {
  const rows = 32
  const columns = 36
  const sheet = new THREE.PlaneGeometry(1, 1, columns, rows)
  const { position, uv } = sheet.attributes
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i)
    const v = 1 - uv.getY(i)
    const travel = (Math.sqrt(v + 0.045) - Math.sqrt(0.045)) / (Math.sqrt(1.045) - Math.sqrt(0.045))
    const fold = Math.sin(31 * u + 0.58 * travel) * 0.084 + Math.sin(18 * u) * 0.066
    const width = THREE.MathUtils.lerp(SHEET_TOP_WIDTH, SHEET_BOTTOM_WIDTH, travel)
    const x = (u - 0.5) * width + travel * (0.073 * Math.sin(15 * u) + 0.04 * Math.sin(4 * v))
    const y = THREE.MathUtils.lerp(LIP.y, poolY - 0.025, v)
    const z = THREE.MathUtils.lerp(LIP.z, SPLASH_Z + fold, travel)
    position.setXYZ(i, x, y, z)
    uv.setY(i, v)
  }
  sheet.computeVertexNormals()
  return sheet
}

/** A small overflow through the front stones, starting just inside the rim. */
function spillway(poolY) {
  const spill = new THREE.PlaneGeometry(1, 1, 10, 10)
  const { position, uv } = spill.attributes
  for (let i = 0; i < position.count; i++) {
    const u = uv.getX(i)
    const v = 1 - uv.getY(i)
    position.setXYZ(i, (u - 0.5) * (1.14 - 0.23 * v) + 0.19 * v, poolY + 0.009 - (poolY + 0.14) * v * v, 3.33 + 0.5 * v)
    uv.setY(i, v)
  }
  spill.computeVertexNormals()
  return spill
}

/** A winding spring and the mossy shelf under it. The upstream end tucks into the mountain. */
function springGeometry() {
  const course = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-3.25, 6.92, -10.5),
    new THREE.Vector3(-1.22, 6.54, -8.16),
    new THREE.Vector3(0.38, 6.22, -6.3),
    new THREE.Vector3(-0.45, 6, -4.6),
    new THREE.Vector3(0, LIP.y, LIP.z),
  ])
  const rows = 28
  const stream = new THREE.PlaneGeometry(1, 1, 1, rows)
  const shelf = new THREE.PlaneGeometry(1, 1, 7, rows)
  const colors = []
  const bank = [
    [-3.28, -5.7, '#5c4b47'], [-2.72, -0.46, '#76634d'], [-1.82, 0.28, '#9cc637'], [-0.88, 0.01, '#528d38'],
    [0.88, 0.01, '#528d38'], [1.82, 0.28, '#a3cc45'], [2.72, -0.46, '#76634d'], [3.28, -5.7, '#5c4b47'],
  ]
  for (let i = 0; i <= rows; i++) {
    const v = i / rows
    const { x, y, z } = course.getPoint(v)
    const half = SHEET_TOP_WIDTH / 2 - 0.27 * Math.sin(v * Math.PI) - 0.13 * (1 - v)
    for (let side = 0; side < 2; side++) {
      stream.attributes.position.setXYZ(i * 2 + side, x + (side ? half : -half), y, z)
      stream.attributes.uv.setXY(i * 2 + side, side, v)
    }
    bank.forEach(([offset, lift, tint], k) => {
      const t = Math.abs(offset) / 3.28
      const ripple = t * Math.sin(i * 0.65 + k) * 0.29
      // Vary the width of the channel without lifting its bed through the water.
      const bankY = Math.abs(offset) < 1 ? -0.12 : lift + ripple
      const drop = Math.max(0, v - 0.87) * 7.5
      shelf.attributes.position.setXYZ(i * 8 + k, x + offset * half + ripple, y + bankY - 0.055 - drop, z)
      const stone = Math.abs(offset) < 1 ? '#425353' : tint
      colors.push(...new THREE.Color(stone).toArray())
    })
  }
  shelf.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  for (const mesh of [shelf, stream]) mesh.computeVertexNormals()
  return { shelf, stream }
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

/** Reuse the same pebble mesh along each creek bank. */
function Boulders({ matrices, color }) {
  const geometry = useMemo(() => outcrop('#474847', '#c4b799', 1), [])
  const body = useRef(null)
  useLayoutEffect(() => {
    const mesh = body.current
    matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix))
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }, [matrices])
  useLayoutEffect(() => () => geometry.dispose(), [geometry])
  return <instancedMesh ref={body} args={[geometry, toon(color, { vertexColors: true, snow: true }), matrices.length]} castShadow receiveShadow />
}

// A low spray of droplets on ballistic arcs, all drawn in one call. The
// shared water clock stops the spray when reduced motion is enabled.
function Spray({ poolY }) {
  const mesh = useRef(null)
  const drop = useMemo(() => new THREE.Object3D(), [])
  const drops = useMemo(() => Array.from({ length: 68 }, (_, i) => ({
    x: 1.04 * Math.sin(i * 5.3),
    dx: 0.42 * Math.cos(i * 2.4),
    dz: 0.35 + 0.32 * Math.cos(i * 1.3),
    h: 0.19 + 0.35 * Math.sin(i * 0.34) ** 2,
    size: 0.016 + (i % 5) * 0.006,
  })), [])
  useFrame(() => {
    const time = SEA_UNIFORMS.uTime.value
    drops.forEach(({ x, dx, dz, h, size }, i) => {
      const t = (time * 0.76 / Math.sqrt(h) + i * 0.618) % 1
      const r = size * Math.sin(t * Math.PI)
      drop.position.set(x + t * dx, poolY + 4 * h * t * (1 - t), SPLASH_Z + t * dz)
      drop.scale.set(r, r * (1 + Math.abs(t - 0.5) * 2.1), r)
      drop.updateMatrix()
      mesh.current.setMatrixAt(i, drop.matrix)
    })
    mesh.current.instanceMatrix.needsUpdate = true
    mesh.current.material.color.copy(SEA_UNIFORMS.uFoam.value)
  })
  return (
    <instancedMesh ref={mesh} args={[null, null, drops.length]} renderOrder={3}>
      <icosahedronGeometry args={[1, 0]} />
      <meshBasicMaterial transparent opacity={0.75} depthWrite={false} />
    </instancedMesh>
  )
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
  alpha = (0.62 + 0.3 * clamp(glint * 0.5 + bank, 0.0, 1.0)) * (1.0 - smoothstep(0.94, 1.0, across));
  // Fade the current and its bank foam together before reaching open water.
  alpha *= smoothstep(${CREEK_OUTLET.toFixed(4)}, ${CREEK_FADE_START.toFixed(4)}, vWaterLocal.y);
`

/** A ribbon laid along the creek's line (terrain STREAM), its surface just under the banks. */
function creekGeometry() {
  const positions = []
  const uvs = []
  const index = []
  const rows = creekSurface()
  rows.forEach(({ x, y, z, sideX, sideZ, along }, i) => {
    positions.push(x + sideX, y, z + sideZ, x - sideX, y, z - sideZ)
    uvs.push(0, along / 4, 1, along / 4)
    if (i < rows.length - 1) {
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
  // The fishing float and the swimming fish use the same rendered waterline.
  const poolY = (fallsPoolY() - ground) / FALLS.scale
  const bank = useMemo(() => marshBank(poolY), [poolY])
  const leaves = useMemo(() => duckweedTexture(), [])
  const water = useMemo(() => ({
    sheet: sheetGeometry(poolY),
    ...springGeometry(),
    pool: poolGeometry(poolY),
    bed: bedGeometry(poolY - 0.33),
    outlet: spillway(poolY),
    outletMaterial: waterMaterial('hup-marsh-outlet', OUTLET_FRAGMENT, 0.21),
    sheetMaterial: waterMaterial('hup-marsh-falls', SHEET_FRAGMENT, 0.34),
    streamMaterial: waterMaterial('hup-falls-stream', STREAM_FRAGMENT),
    poolMaterial: waterMaterial('hup-marsh-pool', POOL_FRAGMENT, 0.21, leaves),
  }), [poolY, leaves])
  useLayoutEffect(() => () => {
    leaves.dispose()
    bank.rock.dispose()
    bank.plants.dispose()
    for (const item of Object.values(water)) item.dispose()
  }, [bank, water, leaves])

  return (
    <>
      <Creek />
      <group position={[FALLS.x, ground, FALLS.z]} rotation-y={FALLS.facing} scale={FALLS.scale}>
        <mesh geometry={bank.rock} material={toon('#ffffff', { vertexColors: true, snow: true })} castShadow receiveShadow />
        <mesh geometry={bank.plants} material={toon('#ffffff', { vertexColors: true, side: THREE.DoubleSide })} castShadow receiveShadow />
        <mesh geometry={water.shelf} material={toon('#ffffff', { vertexColors: true, snow: true, side: THREE.DoubleSide })} receiveShadow />
        <mesh geometry={water.bed} material={toon('#285745')} receiveShadow />
        <PondLife poolY={poolY} stones={bank.stones} />
        <mesh geometry={water.pool} material={water.poolMaterial} renderOrder={1} />
        <mesh geometry={water.stream} material={water.streamMaterial} renderOrder={1} />
        <mesh geometry={water.outlet} material={water.outletMaterial} renderOrder={2} />
        <mesh geometry={water.sheet} material={water.sheetMaterial} renderOrder={2} />
        <Spray poolY={poolY} />
      </group>
    </>
  )
}
