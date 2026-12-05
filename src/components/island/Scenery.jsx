'use client'

/**
 * @file components/island/Scenery.jsx
 * @description Everything that stays put on Hup Island, drawn in the Hup Globes look: toon
 * shading in soft bands, an ink outline round every solid thing, the globes' pastel beach palette,
 * and the globes' sea (flat turquoise deepening to blue, a white lap of foam at the shore and
 * bands of wave lines rolling in). Props: ringed palms with arching fronds, round trees, striped
 * umbrellas and towels, straw huts, rocks, starfish, beach balls, wooden bridges and a pier, the
 * lighthouse, and "hup.social" written in the sand where visitors arrive. Repeated props are
 * instanced, outlines included, so the island draws in a handful of calls.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { loadIslandFont } from './islandFont'
import { BRIDGES, PIER, SPAWN, heightAt, islandProps, volcanoRadius } from './terrain'
import { PALETTE, gradientMap, outline, toon } from './toon'
import { GlobeProp } from './DecorObject'
import Boats from './Boats'
import Gulls from './Gulls'
import BeachPriceBoards from './BeachPriceBoards'
import { makePalmFrond } from './palmFrond'
import { mushroomShapes, mushroomSpot } from './propBuilders'
import BananaGrove from './BananaGrove'
import BeachWalkers from './BeachWalkers'
import Farmstead from './Farmstead'
import { SEA_UNIFORMS, SKY_UNIFORMS, SUN_DIRECTION } from './daylight'

// --- Building blocks ---

/** A mesh with its ink outline. */
function Solid({ geometry, color, position, rotation, cast = true, line = true }) {
  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={geometry} material={toon(color)} castShadow={cast} receiveShadow />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

/**
 * One instanced mesh, and its outline, placed from a list of matrices. Foliage passes
 * `receive={false}`: shadows from other leaves break up a round crown into jagged speckle, and the
 * toon ramp already shapes it.
 */
function Instances({ geometry, color, matrices, cast = true, line = true, receive = true }) {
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
  if (!matrices.length) return null
  return (
    <>
      <instancedMesh ref={body} args={[geometry, toon(color), matrices.length]} castShadow={cast} receiveShadow={receive} />
      {line && <instancedMesh ref={hull} args={[geometry, outline(color), matrices.length]} />}
    </>
  )
}

const compose = (x, y, z, { turn = 0, tiltX = 0, tiltZ = 0, scale = 1, sx, sy, sz } = {}) =>
  new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(tiltX, turn, tiltZ, 'YXZ')),
    new THREE.Vector3(sx ?? scale, sy ?? scale, sz ?? scale),
  )

/** Paints a geometry's faces in stripes round its vertical axis (umbrellas, beach balls). */
const striped = (geometry, colors, segments) => {
  const flat = geometry.toNonIndexed()
  const position = flat.attributes.position
  const color = new THREE.Color()
  const data = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i += 3) {
    // The face's middle decides its stripe, so stripes have crisp edges
    const x = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3
    const z = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3
    const stripe = Math.floor(((Math.atan2(z, x) / (Math.PI * 2) + 1) % 1) * segments)
    color.set(colors[stripe % colors.length])
    for (let k = 0; k < 3; k++) color.toArray(data, (i + k) * 3)
  }
  flat.setAttribute('color', new THREE.BufferAttribute(data, 3))
  flat.computeVertexNormals()
  geometry.dispose()
  return flat
}

// --- Land ---

const LAND = Object.fromEntries(['sand', 'shore', 'grass', 'meadow', 'hill'].map((key) => [key, new THREE.Color(PALETTE[key])]))

const colorFor = (height, out) => {
  if (height < 0.12) return out.copy(LAND.shore)
  if (height < 0.75) return out.copy(LAND.sand)
  if (height < 1.15) return out.copy(LAND.sand).lerp(LAND.grass, (height - 0.75) / 0.4)
  if (height < 3.2) return out.copy(LAND.grass).lerp(LAND.meadow, (height - 1.15) / 2.05)
  return out.copy(LAND.meadow).lerp(LAND.hill, Math.min(1, (height - 3.2) / 2))
}

const craterRock = new THREE.Color('#413733')
const summitRock = new THREE.Color('#b86842')
const forestGreen = new THREE.Color('#467d4b')

const SWASH_VERTEX = /* glsl */ `
  #include <project_vertex>
  vLandWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
`

// The swash keeps time with the sea's lap of foam (same 0.75 rhythm and phase along the shore):
// a thin film of water runs up the sand to a foamy front and slides back, over a band of wet sand.
const SWASH_FRAGMENT = /* glsl */ `
  #include <color_fragment>
  {
    vec2 p = vLandWorld.xz;
    float h = vLandWorld.y;
    if (h < 0.4) {
      float n = valueNoise(p * 0.9 + uTime * 0.05);
      float surge = 0.5 + 0.5 * sin(uTime * 0.75 + p.x * 0.16 + p.y * 0.13);
      float reach = 0.03 + 0.15 * surge * surge + (n - 0.5) * 0.035;
      float wet = 1.0 - smoothstep(0.04, 0.26, h);
      // Wet sand goes warmer and richer, not just darker (plain darkening reads as grey)
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.9, 0.8, 0.7), wet);
      // The film tints the sand under it aqua rather than covering it, so it stays see-through
      float film = 1.0 - smoothstep(reach - 0.012, reach, h);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55 + uShallow * 0.5, film * 0.6);
      float fw = max(fwidth(h), 0.003);
      float front = (1.0 - smoothstep(0.0, fw * 2.0 + 0.01, abs(h - reach))) * (0.55 + 0.45 * smoothstep(0.3, 0.6, n));
      diffuseColor.rgb = mix(diffuseColor.rgb, uFoam, front * 0.85);
    }
  }
`

let land = null
/** The land's toon material, with the swash and wet sand drawn in at the waterline. */
const landMaterial = () => {
  if (!land) {
    land = new THREE.MeshToonMaterial({ color: '#ffffff', vertexColors: true, gradientMap: gradientMap() })
    land.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uTime: SEA_UNIFORMS.uTime, uShallow: SEA_UNIFORMS.uShallow, uFoam: SEA_UNIFORMS.uFoam })
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vLandWorld;\nvoid main() {').replace('#include <project_vertex>', SWASH_VERTEX)
      shader.fragmentShader = shader.fragmentShader
        .replace('void main() {', `uniform float uTime;\nuniform vec3 uShallow;\nuniform vec3 uFoam;\nvarying vec3 vLandWorld;\n${NOISE_GLSL}\nvoid main() {`)
        .replace('#include <color_fragment>', SWASH_FRAGMENT)
    }
    land.customProgramCacheKey = () => 'hup-land-swash'
  }
  return land
}

function Land() {
  const geometry = useMemo(() => {
    const plane = new THREE.PlaneGeometry(TILE, TILE, 300, 300)
    plane.rotateX(-Math.PI / 2)
    const position = plane.attributes.position
    const colors = new Float32Array(position.count * 3)
    const color = new THREE.Color()
    for (let i = 0; i < position.count; i++) {
      const height = heightAt(position.getX(i), position.getZ(i))
      position.setY(i, height)
      colorFor(height, color)
      const radius = volcanoRadius(position.getX(i), position.getZ(i))
      if (radius < 1) {
        color.lerp(forestGreen, 1 - THREE.MathUtils.smoothstep(radius, 0.65, 1))
        color.lerp(summitRock, 1 - THREE.MathUtils.smoothstep(radius, 0.33, 0.55))
        color.lerp(craterRock, 1 - THREE.MathUtils.smoothstep(radius, 0.18, 0.26))
      }
      color.toArray(colors, i * 3)
    }
    plane.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    plane.computeVertexNormals()
    return plane
  }, [])
  useLayoutEffect(() => () => geometry.dispose(), [geometry])
  return <mesh geometry={geometry} material={landMaterial()} receiveShadow />
}

// --- Sea: the globes' water, with depth read from the island's shape ---

const TILE = 380
const DEPTH_RES = 320
const MAX_DEPTH = 6

/** How deep the water is across the island's tile, as a texture the sea shader reads. */
function depthTexture() {
  const data = new Uint8Array(DEPTH_RES * DEPTH_RES)
  for (let j = 0; j < DEPTH_RES; j++) {
    for (let i = 0; i < DEPTH_RES; i++) {
      const x = (i / (DEPTH_RES - 1) - 0.5) * TILE
      const z = (j / (DEPTH_RES - 1) - 0.5) * TILE
      data[j * DEPTH_RES + i] = Math.round((Math.min(MAX_DEPTH, Math.max(0, -heightAt(x, z))) / MAX_DEPTH) * 255)
    }
  }
  const texture = new THREE.DataTexture(data, DEPTH_RES, DEPTH_RES, THREE.RedFormat)
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** Smooth value noise, shared by the sea and the wet beach so their foam breaks up alike. */
const NOISE_GLSL = /* glsl */ `
  float hash2(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
  }
`

const WATER_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const WATER_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uShallow;
  uniform vec3 uDeep;
  uniform vec3 uFoam;
  uniform sampler2D uDepth;
  uniform float uTile;
  uniform float uMaxDepth;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  ${NOISE_GLSL}
  void main() {
    vec2 uv = vWorld.xz / uTile + 0.5;
    bool inside = uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0;
    float d = inside ? texture2D(uDepth, uv).r * uMaxDepth : uMaxDepth;
    vec2 p = vWorld.xz;
    float slow = valueNoise(p * 0.35 + vec2(uTime * 0.05, -uTime * 0.04));
    float fine = valueNoise(p * 1.3 - uTime * 0.12);
    vec3 color = mix(uShallow, uDeep, smoothstep(0.3, 4.5, d));
    // Clear shallows: a pale, see-through band where the sand shows under the water
    color = mix(color, mix(uShallow, uFoam, 0.3), (1.0 - smoothstep(0.0, 0.9, d)) * 0.6);
    // A lap of foam at the shore that breathes in and out, its edge broken up
    float edge = max(fwidth(d), 0.06);
    float lap = 0.10 + 0.04 * sin(uTime * 0.75 + p.x * 0.16 + p.y * 0.13);
    float foam = 1.0 - smoothstep(lap - edge, lap + edge, d + (fine - 0.5) * 0.08);
    // A second, patchy line of foam trailing a little further out
    float lap2 = lap + 0.2 + 0.05 * sin(uTime * 0.75 - 1.2 + p.x * 0.11);
    float trail = (1.0 - smoothstep(0.0, edge * 1.5 + 0.03, abs(d - lap2))) * smoothstep(0.35, 0.65, fine);
    // Wave crests rolling in, in torn streaks rather than even rings
    float crest = cos(d * 3.2 - uTime * 0.64 + 0.4 * sin(p.y * 0.15) + slow * 1.4);
    float wave = smoothstep(0.6, 1.0, crest) * smoothstep(0.18, 0.5, d) * (1.0 - smoothstep(0.75, 2.2, d));
    wave *= smoothstep(0.35, 0.75, slow * 0.6 + fine * 0.6);
    // Open water: long glints of light, faded out with distance so they never shimmer
    float glint = smoothstep(0.8, 0.9, valueNoise(vec2(p.x * 0.6, p.y * 2.2) + uTime * vec2(0.15, 0.35)));
    glint *= smoothstep(1.5, 4.0, d) * (1.0 - smoothstep(0.15, 0.6, fwidth(p.y))) * 0.4;
    color = mix(color, uFoam, clamp(foam * 0.85 + trail * 0.45 + wave * 0.3 + glint, 0.0, 1.0));
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

const swimShape = new THREE.SphereGeometry(1, 14, 10)

function Swimmer({ x, z, phase, suit, skin, hair, floating = false }) {
  const swimmer = useRef(null)
  const arms = useRef([])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const lap = t * (floating ? 0.045 : 0.19) + phase
    const stroke = t * 2.8 + phase
    const bob = floating ? Math.sin(t * 0.9 + phase) : Math.cos(stroke * 2)
    swimmer.current.position.set(x + 4 * Math.cos(lap), 0.05 + 0.025 * bob, z + 2.5 * Math.sin(lap))
    swimmer.current.rotation.y = Math.atan2(-4 * Math.sin(lap), 2.5 * Math.cos(lap))
    swimmer.current.rotation.z = floating ? bob * 0.055 : 0
    arms.current.forEach((arm, i) => {
      arm.rotation.x = floating ? bob * 0.08 : stroke + i * Math.PI
    })
  })
  return (
    <group ref={swimmer}>
      <mesh geometry={swimShape} material={toon(skin)} scale={[0.165, 0.115, 0.37]} />
      <mesh geometry={swimShape} material={toon(suit)} position={[0, 0, -0.23]} scale={[0.205, 0.135, 0.19]} />
      <mesh geometry={swimShape} material={toon(suit)} position={[0, 0.005, 0.17]} scale={[0.216, 0.143, 0.134]} />
      <group position={[0, floating ? 0.09 : 0.15, 0.4]} rotation-x={floating ? -1.32 : 0}>
        <mesh geometry={swimShape} material={toon(skin)} scale={[0.15, 0.17, 0.16]} />
        <mesh geometry={swimShape} material={toon(hair)} position={[0, 0.08, -0.04]} scale={[0.16, 0.12, 0.16]} />
        <mesh geometry={swimShape} material={toon(hair)} position={[0, 0.15, -0.17]} scale={[0.095, 0.09, 0.10]} />
        <mesh geometry={swimShape} material={toon('#f5c480')} position={[0, 0.02, 0.15]} scale={[0.06, 0.014, 0.014]} />
        {[-1, 1].map((side) => (
          <group key={side} position={[side * 0.065, 0.029, 0.14]} rotation={[0, side * 0.35, side * 0.22]}>
            <mesh geometry={swimShape} material={toon('#ffe2bb')} scale={[0.073, 0.048, 0.018]} />
            <mesh geometry={swimShape} material={toon('#382738')} position-z={0.01} scale={[0.061, 0.036, 0.015]} />
          </group>
        ))}
      </group>
      {[-1, 1].map((side, i) => (
        <group key={side}>
          <mesh geometry={swimShape} material={toon(skin)} position={[side * 0.12, -0.036, -0.57]} rotation-y={-side * 0.1} scale={[0.084, 0.08, 0.33]} />
          <group ref={(arm) => { arms.current[i] = arm }} position={[side * 0.18, 0.035, 0.17]} rotation-y={floating ? side * 1.4 : 0}>
            <mesh geometry={swimShape} material={toon(skin)} position={[side * 0.07, 0, 0.17]} rotation-y={side * 0.32} scale={[0.058, 0.06, 0.23]} />
          </group>
        </group>
      ))}
    </group>
  )
}

function Sea() {
  const sea = useRef(null)
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          {
            uTime: { value: 0 },
            uDepth: { value: null },
            uTile: { value: TILE },
            uMaxDepth: { value: MAX_DEPTH },
          },
        ]),
        vertexShader: WATER_VERTEX,
        fragmentShader: WATER_FRAGMENT,
        fog: true,
      }),
    [],
  )
  useEffect(() => {
    const texture = depthTexture()
    // Its colours are island time's, shared with DayNight (merge above would have copied them)
    Object.assign(sea.current.material.uniforms, SEA_UNIFORMS)
    sea.current.material.uniformsNeedUpdate = true
    sea.current.material.uniforms.uDepth.value = texture
    return () => {
      texture.dispose()
      material.dispose()
    }
  }, [material])
  useFrame((_, delta) => {
    sea.current.material.uniforms.uTime.value += delta
  })
  return (
    <mesh ref={sea} rotation-x={-Math.PI / 2} position-y={0.02} material={material}>
      <planeGeometry args={[2400, 2400, 1, 1]} />
    </mesh>
  )
}

// --- Sky ---

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const SKY_FRAGMENT = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform float uNight;
  uniform float uStars;
  uniform float uTime;
  varying vec3 vDir;
  float hash(vec3 p) {
    return fract(sin(dot(p, vec3(12.9898, 78.233, 45.164))) * 43758.5453);
  }
  void main() {
    vec3 dir = normalize(vDir);
    float up = clamp(dir.y, 0.0, 1.0);
    vec3 color = mix(uHorizon, uTop, smoothstep(0.0, 0.55, up));
    float toward = max(dot(dir, uSunDir), 0.0);
    // By day the sun and its glow; by night a soft moon in the same place
    color += vec3(1.0, 0.95, 0.85) * (smoothstep(0.9975, 0.999, toward) * 0.6 + pow(toward, 14.0) * 0.12) * (1.0 - uNight);
    color = mix(color, vec3(1.0, 0.97, 0.86), smoothstep(0.99935, 0.9996, toward) * uNight);
    color += vec3(0.75, 0.8, 1.0) * pow(toward, 90.0) * 0.18 * uNight;
    // Stars: one in a few hundred cells of the sky holds a round dot that twinkles
    if (uStars > 0.0) {
      vec3 p = dir * 140.0;
      vec3 cell = floor(p);
      float lucky = hash(cell);
      vec3 spot = vec3(hash(cell + 1.3), hash(cell + 2.7), hash(cell + 4.1)) * 0.6 + 0.2;
      float dot = 1.0 - smoothstep(0.05, 0.12, length(fract(p) - spot));
      float twinkle = 0.65 + 0.35 * sin(uTime * (1.5 + lucky * 3.0) + lucky * 40.0);
      color += vec3(1.0, 0.98, 0.9) * step(0.986, lucky) * dot * twinkle * uStars * smoothstep(0.02, 0.2, dir.y);
    }
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`

export { SUN_DIRECTION }

function Sky() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        // Island time's, shared with DayNight
        uniforms: SKY_UNIFORMS,
        vertexShader: SKY_VERTEX,
        fragmentShader: SKY_FRAGMENT,
        side: THREE.BackSide,
        depthWrite: false,
      }),
    [],
  )
  useLayoutEffect(() => () => material.dispose(), [material])
  return (
    <mesh material={material} renderOrder={-1}>
      <sphereGeometry args={[1100, 32, 16]} />
    </mesh>
  )
}

// --- Props ---

/** Palms as on the globes: a ringed trunk that bends out to sea, layered arching fronds, coconuts. */
export function Palms({ palms }) {
  const parts = useMemo(() => {
    const light = []
    const dark = []
    const fronds = []
    const nuts = []
    palms.forEach((palm) => {
      const outward = Math.atan2(palm.x, palm.z)
      const segment = 0.92 * palm.size
      let x = palm.x
      let y = palm.y - 0.1
      let z = palm.z
      let lean = 0
      for (let i = 0; i < 7; i++) {
        // Each ring leans a little more than the one below: a gentle curve, not a stick
        lean += 0.05 + (palm.turn % 0.04)
        const shrink = palm.size * (1 - i * 0.05)
        const half = segment * 0.5
        const matrix = compose(x + Math.sin(outward) * Math.sin(lean) * half, y + Math.cos(lean) * half, z + Math.cos(outward) * Math.sin(lean) * half, { turn: outward, tiltX: lean, sx: shrink, sz: shrink, sy: palm.size })
        ;(i % 2 ? dark : light).push(matrix)
        x += Math.sin(outward) * Math.sin(lean) * segment
        z += Math.cos(outward) * Math.sin(lean) * segment
        y += Math.cos(lean) * segment
      }
      for (let i = 0; i < 7; i++) {
        const around = palm.turn + (i / 7) * Math.PI * 2
        const lift = -0.12 + 0.19 * Math.sin(around * 3)
        fronds.push(compose(x, y, z, { turn: around, tiltX: lift, scale: palm.size }))
        if (i % 2 === 0) {
          fronds.push(compose(x, y, z, { turn: around + 0.38, tiltX: -0.57, scale: palm.size * 0.72 }))
        }
      }
      for (let i = 0; i < 3; i++) {
        const around = palm.turn + i * 2.1
        nuts.push(compose(x + Math.sin(around) * 0.26, y - 0.18, z + Math.cos(around) * 0.26, { scale: palm.size }))
      }
    })
    return { light, dark, fronds, nuts }
  }, [palms])
  const geometry = useMemo(() => {
    const frond = makePalmFrond()
    return { ring: new THREE.CylinderGeometry(0.2, 0.25, 0.94, 10), ring2: new THREE.CylinderGeometry(0.2, 0.25, 0.94, 10), frond, nut: new THREE.SphereGeometry(0.16, 10, 8) }
  }, [])
  return (
    <>
      <Instances geometry={geometry.ring} color={PALETTE.trunk} matrices={parts.light} />
      <Instances geometry={geometry.ring2} color={PALETTE.trunkDark} matrices={parts.dark} />
      <Instances geometry={geometry.frond} color={PALETTE.foliage} matrices={parts.fronds} receive={false} />
      <Instances geometry={geometry.nut} color="#8a5a33" matrices={parts.nuts} line={false} />
    </>
  )
}

/** Forked inland trees with low spreading boughs and a lighter upper crown. */
function Trees({ trees }) {
  const geometry = useMemo(() => ({ trunk: new THREE.CylinderGeometry(0.22, 0.32, 2, 8), puff: new THREE.SphereGeometry(1, 16, 12), puff2: new THREE.SphereGeometry(1, 16, 12) }), [])
  const parts = useMemo(() => {
    const trunk = []
    const light = []
    const dark = []
    trees.forEach((t) => {
      trunk.push(compose(t.x, t.y + 1 * t.size, t.z, { scale: t.size }))
      for (let i = 0; i < 3; i++) {
        const turn = t.turn + i * Math.PI * 2 / 3
        const reach = (0.85 + 0.16 * Math.cos(turn)) * t.size
        const dx = Math.sin(turn) * reach
        const dz = Math.cos(turn) * reach
        const branchHeight = (1.86 + i * 0.18) * t.size
        trunk.push(compose(t.x + dx * 0.45, t.y + branchHeight, t.z + dz * 0.45, {
          turn, tiltX: 0.64, sx: t.size * 0.52, sy: t.size * 0.77, sz: t.size * 0.52,
        }))
        dark.push(compose(t.x + dx, t.y + branchHeight + 0.8 * t.size, t.z + dz, {
          turn, sx: 1.14 * t.size, sy: 0.86 * t.size, sz: t.size,
        }))
      }
      light.push(compose(t.x, t.y + 3.42 * t.size, t.z, { turn: t.turn, sx: 1.33 * t.size, sy: 1.1 * t.size, sz: 1.19 * t.size }))
    })
    return { trunk, light, dark }
  }, [trees])
  return (
    <>
      <Instances geometry={geometry.trunk} color={PALETTE.trunk} matrices={parts.trunk} />
      <Instances geometry={geometry.puff} color={PALETTE.meadow} matrices={parts.light} receive={false} />
      <Instances geometry={geometry.puff2} color={PALETTE.foliageDark} matrices={parts.dark} receive={false} />
    </>
  )
}

const UMBRELLA_COLORS = ['#ff7b8b', '#ffb347', '#5fc8ff', '#a98bff', '#5fd39a']

/** A striped beach umbrella with a striped towel beside it. */
function Umbrella({ spot, color }) {
  const shapes = useMemo(() => {
    const canopy = striped(new THREE.ConeGeometry(1.8, 0.75, 16, 1, true), ['#ffffff', color], 8)
    const box = new THREE.BoxGeometry(1.9, 0.05, 0.95, 6, 1, 1)
    const towel = box.toNonIndexed()
    box.dispose()
    const position = towel.attributes.position
    const data = new Float32Array(position.count * 3)
    const paint = new THREE.Color()
    for (let i = 0; i < position.count; i += 3) {
      const x = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3
      paint.set(Math.floor((x + 0.95) / 0.32) % 2 ? '#ffffff' : color)
      for (let k = 0; k < 3; k++) paint.toArray(data, (i + k) * 3)
    }
    towel.setAttribute('color', new THREE.BufferAttribute(data, 3))
    return { canopy, towel, pole: new THREE.CylinderGeometry(0.05, 0.05, 2.6, 8), knob: new THREE.SphereGeometry(0.12, 10, 8) }
  }, [color])
  useEffect(() => () => Object.values(shapes).forEach((geometry) => geometry.dispose()), [shapes])
  return (
    <group position={[spot.x, spot.y, spot.z]} rotation-y={spot.turn}>
      <group rotation-z={0.12}>
        <Solid geometry={shapes.pole} color="#f6f2ea" position={[0, 1.3, 0]} />
        <mesh geometry={shapes.canopy} material={toon('#ffffff', { vertexColors: true, side: THREE.DoubleSide })} position-y={2.6} castShadow />
        <mesh geometry={shapes.canopy} material={outline(color)} position-y={2.6} />
        <Solid geometry={shapes.knob} color={color} position={[0, 3, 0]} />
      </group>
      <mesh geometry={shapes.towel} material={toon('#ffffff', { vertexColors: true })} position={[1.6, 0.04, 0.2]} rotation-y={0.3} receiveShadow />
    </group>
  )
}

function Rocks({ rocks }) {
  const geometry = useMemo(() => new THREE.SphereGeometry(0.9, 10, 8), [])
  const matrices = useMemo(() => rocks.map((r) => compose(r.x, r.y + 0.15, r.z, { turn: r.turn, sx: r.size * 1.3, sy: r.size * 0.7, sz: r.size })), [rocks])
  return <Instances geometry={geometry} color={PALETTE.rock} matrices={matrices} />
}

/** Little red and honey-coloured mushroom clusters tucked into the island's wooded meadows. */
// A patch is 4–6 toadstools: a big one in the middle, others leaning out round it, a baby or two.
// Everything is instanced, so all the meadow's mushrooms draw in a handful of calls.
function Mushrooms({ patches }) {
  // Each Instances disposes its own geometry, so the honey caps get a copy of their own
  const geometry = useMemo(() => {
    const shapes = mushroomShapes()
    return { ...shapes, honeyCap: shapes.cap.clone() }
  }, [])
  const parts = useMemo(() => {
    const parts = { stems: [], red: [], honey: [], spots: [] }
    patches.forEach((patch, p) => {
      const count = 4 + (p % 3)
      for (let i = 0; i < count; i++) {
        const lucky = (Math.abs(Math.sin((p + 1) * 91.7 + i * 12.3)) * 43758.5453) % 1
        const angle = (i / count) * Math.PI * 2 + patch.turn + lucky
        const distance = i === 0 ? 0 : 0.45 + lucky * 0.35
        const size = i === 0 ? 1 : i > 3 ? 0.4 + lucky * 0.15 : 0.62 + lucky * 0.2
        const x = patch.x + Math.cos(angle) * distance
        const z = patch.z + Math.sin(angle) * distance
        // Lean away from the middle of the cluster, round the axis UP × outward
        const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(Math.sin(angle), 0, -Math.cos(angle)), i === 0 ? 0 : 0.12 + lucky * 0.12)
        const mushroom = new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(x, z) - 0.02, z), lean, new THREE.Vector3(size, size, size))
        parts.stems.push(mushroom)
        const red = i % 2 === 0
        const width = red ? 0.36 : 0.4
        const cap = mushroom.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(0, 0.37, 0), new THREE.Quaternion(), new THREE.Vector3(width, width * (red ? 1 : 0.72), width)))
        ;(red ? parts.red : parts.honey).push(cap)
        if (red) for (let k = 0; k < 6; k++) parts.spots.push(cap.clone().multiply(mushroomSpot(k, lucky)))
      }
    })
    return parts
  }, [patches])
  return (
    <>
      <Instances geometry={geometry.stem} color="#fff0cf" matrices={parts.stems} />
      <Instances geometry={geometry.cap} color="#e0524a" matrices={parts.red} />
      <Instances geometry={geometry.honeyCap} color="#e5a84f" matrices={parts.honey} />
      <Instances geometry={geometry.spot} color="#fff4dc" matrices={parts.spots} cast={false} line={false} />
    </>
  )
}

/** Little coral starfish on the wet sand. */
function Starfish({ spots }) {
  const geometry = useMemo(() => {
    const shape = new THREE.Shape()
    for (let i = 0; i <= 10; i++) {
      const angle = (i / 10) * Math.PI * 2 + Math.PI / 2
      const r = i % 2 ? 0.16 : 0.42
      if (i === 0) shape.moveTo(Math.cos(angle) * r, Math.sin(angle) * r)
      else shape.lineTo(Math.cos(angle) * r, Math.sin(angle) * r)
    }
    const star = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.05, bevelSegments: 2 })
    star.rotateX(-Math.PI / 2)
    return star
  }, [])
  const matrices = useMemo(() => spots.map((s) => compose(s.x, Math.max(s.y, 0.04) + 0.02, s.z, { turn: s.turn, scale: s.size })), [spots])
  return <Instances geometry={geometry} color={PALETTE.coral} matrices={matrices} />
}

function Balls({ spots }) {
  const geometry = useMemo(() => striped(new THREE.SphereGeometry(0.42, 18, 12), ['#ffffff', '#ff6b8b', '#ffd166', '#5fc8ff'], 6), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  return spots.map((s, i) => (
    <group key={i} position={[s.x, s.y + 0.42, s.z]} rotation={[0.4, s.turn, 0.2]}>
      <mesh geometry={geometry} material={toon('#ffffff', { vertexColors: true })} castShadow />
      <mesh geometry={geometry} material={outline('#ff6b8b')} />
    </group>
  ))
}

function Hut({ hut }) {
  const facing = Math.atan2(-hut.x, -hut.z)
  const geometry = useMemo(() => ({ walls: new THREE.BoxGeometry(4, 2.6, 3.4), roof: new THREE.ConeGeometry(3.6, 2, 4), door: new THREE.BoxGeometry(1, 1.9, 0.08), sill: new THREE.BoxGeometry(4.3, 0.3, 3.7) }), [])
  useEffect(() => () => Object.values(geometry).forEach((g) => g.dispose()), [geometry])
  return (
    <group position={[hut.x, hut.y, hut.z]} rotation-y={facing}>
      <Solid geometry={geometry.sill} color={PALETTE.woodDark} position={[0, 0.15, 0]} />
      <Solid geometry={geometry.walls} color="#f3d9ae" position={[0, 1.6, 0]} />
      <Solid geometry={geometry.roof} color="#eab25c" position={[0, 3.9, 0]} rotation={[0, Math.PI / 4, 0]} />
      <Solid geometry={geometry.door} color={PALETTE.woodDark} position={[0, 1.25, 1.71]} line={false} />
    </group>
  )
}

/** A wooden deck from `start` to `end`: planks on posts, with rails. */
function Deck({ deck }) {
  const dx = deck.end.x - deck.start.x
  const dz = deck.end.z - deck.start.z
  const length = Math.hypot(dx, dz)
  const angle = Math.atan2(dx, dz)
  const posts = Math.max(2, Math.round(length / 4))
  const geometry = useMemo(
    () => ({ deck: new THREE.BoxGeometry(deck.width, 0.24, length), post: new THREE.CylinderGeometry(0.14, 0.14, deck.deck + 2.5, 8), rail: new THREE.BoxGeometry(0.12, 0.12, length), stub: new THREE.CylinderGeometry(0.07, 0.07, 0.9, 6) }),
    [deck.width, deck.deck, length],
  )
  useEffect(() => () => Object.values(geometry).forEach((g) => g.dispose()), [geometry])
  return (
    <group position={[(deck.start.x + deck.end.x) / 2, 0, (deck.start.z + deck.end.z) / 2]} rotation-y={angle}>
      <Solid geometry={geometry.deck} color={PALETTE.wood} position={[0, deck.deck - 0.12, 0]} />
      {Array.from({ length: posts + 1 }, (_, i) => {
        const z = -length / 2 + (i / posts) * length
        return [-1, 1].map((side) => (
          <group key={`${i}${side}`} position={[side * (deck.width / 2 - 0.1), 0, z]}>
            <Solid geometry={geometry.post} color={PALETTE.woodDark} position={[0, (deck.deck - 2.5) / 2, 0]} line={false} />
            <mesh geometry={geometry.stub} material={toon(PALETTE.woodDark)} position-y={deck.deck + 0.45} />
          </group>
        ))
      })}
      {[-1, 1].map((side) => (
        <Solid key={side} geometry={geometry.rail} color={PALETTE.woodDark} position={[side * (deck.width / 2 - 0.1), deck.deck + 0.9, 0]} />
      ))}
    </group>
  )
}

function Lighthouse({ at }) {
  const lamp = useRef(null)
  useFrame(({ clock }) => {
    if (lamp.current) lamp.current.rotation.y = clock.elapsedTime * 0.8
  })
  const geometry = useMemo(
    () => ({
      bands: [0, 1, 2, 3].map((band) => new THREE.CylinderGeometry(1.25 - band * 0.16, 1.4 - band * 0.16, 2.6, 20)),
      lamp: new THREE.CylinderGeometry(0.85, 0.85, 1.3, 16),
      cap: new THREE.ConeGeometry(1.15, 1.2, 16),
      base: new THREE.CylinderGeometry(1.9, 2.1, 0.6, 20),
    }),
    [],
  )
  return (
    <group position={[at.x, at.y, at.z]}>
      <Solid geometry={geometry.base} color={PALETTE.rock} position={[0, 0.2, 0]} />
      {geometry.bands.map((band, i) => (
        <Solid key={i} geometry={band} color={i % 2 ? '#ff6b7a' : '#fffaf2'} position={[0, 1.8 + i * 2.6, 0]} />
      ))}
      <mesh geometry={geometry.lamp} material={toon('#fff3b0', { emissive: '#ffd84a' })} position-y={11.9} />
      <Solid geometry={geometry.cap} color="#ff6b7a" position={[0, 13.1, 0]} />
      <group ref={lamp} position-y={11.9}>
        <mesh position-x={6} rotation-z={Math.PI / 2}>
          <coneGeometry args={[1.4, 12, 16, 1, true]} />
          <meshBasicMaterial color="#fff6c8" transparent opacity={0.18} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      </group>
    </group>
  )
}

/** "hup.social" traced into the sand ahead of where visitors arrive, as on every globe. */
function SandWriting({ text = 'hup.social' }) {
  const [font, setFont] = useState(null)
  useEffect(() => {
    let live = true
    loadIslandFont().then((family) => live && setFont(family))
    return () => {
      live = false
    }
  }, [])
  const writing = useMemo(() => {
    if (!font) return null
    const canvas = document.createElement('canvas')
    canvas.width = 1024
    canvas.height = 340
    const g = canvas.getContext('2d')
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.lineJoin = 'round'
    let size = canvas.height * 0.8
    g.font = `700 ${size}px ${font}`
    size = Math.min(size, (size * canvas.width * 0.92) / g.measureText(text).width)
    g.font = `700 ${size}px ${font}`
    g.lineWidth = size * 0.045
    const groove = new THREE.Color(PALETTE.sand).multiplyScalar(0.62).getStyle()
    const draw = (color, alpha, dy) => {
      g.globalAlpha = alpha
      g.fillStyle = color
      g.strokeStyle = color
      g.fillText(text, canvas.width / 2, canvas.height / 2 + dy)
      g.strokeText(text, canvas.width / 2, canvas.height / 2 + dy)
    }
    draw('#ffffff', 0.55, size * 0.04)
    draw(groove, 0.8, 0)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 8
    // Laid on the sand ahead of the visitor, reading the right way from where they stand
    // Ahead of the visitor and a step toward the sea, so they see it past their own shoulder
    const right = SPAWN.facing - Math.PI / 2
    const cx = SPAWN.x + Math.sin(SPAWN.facing) * 5.5 - Math.sin(right) * 1.4
    const cz = SPAWN.z + Math.cos(SPAWN.facing) * 5.5 - Math.cos(right) * 1.4
    const plane = new THREE.PlaneGeometry(6.4, 2.1, 40, 14)
    plane.rotateX(-Math.PI / 2)
    plane.rotateY(SPAWN.facing + Math.PI)
    plane.translate(cx, 0, cz)
    const position = plane.attributes.position
    for (let i = 0; i < position.count; i++) position.setY(i, heightAt(position.getX(i), position.getZ(i)) + 0.03)
    return { map, plane }
  }, [font, text])
  useEffect(
    () => () => {
      writing?.map.dispose()
      writing?.plane.dispose()
    },
    [writing],
  )
  if (!writing) return null
  return (
    <mesh geometry={writing.plane} receiveShadow>
      <meshToonMaterial map={writing.map} gradientMap={gradientMap()} transparent depthWrite={false} polygonOffset polygonOffsetFactor={-2} />
    </mesh>
  )
}

export default function Scenery() {
  const props = useMemo(() => islandProps(), [])
  return (
    <>
      <Sky />
      <Gulls />
      <Land />
      <Sea />
      <Swimmer x={-30} z={70} phase={0} suit="#e87985" skin="#c98f68" hair="#55392f" />
      <Swimmer floating x={-10} z={75} phase={2} suit="#51bcb1" skin="#f1bf96" hair="#584435" />
      <Swimmer x={-35} z={80} phase={4} suit="#a087d2" skin="#94664a" hair="#322934" />
      <SandWriting />
      <BeachPriceBoards />
      <Palms palms={props.palms} />
      <Trees trees={props.trees} />
      <BananaGrove />
      <BeachWalkers />
      {props.umbrellas.map((spot, i) => <Umbrella key={i} spot={spot} color={UMBRELLA_COLORS[i % UMBRELLA_COLORS.length]} />)}
      <Rocks rocks={props.rocks} />
      <Mushrooms patches={props.mushrooms} />
      {props.farm && <Farmstead farm={props.farm} />}
      <Starfish spots={props.starfish} />
      <Balls spots={props.balls} />
      {props.huts.map((hut, i) => <Hut key={i} hut={hut} />)}
      {BRIDGES.map((bridge, i) => <Deck key={i} deck={bridge} />)}
      <Deck deck={PIER} />
      <Lighthouse at={props.lighthouse} />
      <Boats />
      {/* Lying along the shore: a towel's length (its local x) turned onto the beach's tangent */}
      {props.sunbathers.map((spot) => (
        <group key={spot.seed} position={[spot.x, spot.y - 0.02, spot.z]} rotation-y={Math.atan2(-Math.cos(spot.angle), -Math.sin(spot.angle)) + (spot.turn - Math.PI) * 0.08}>
          <GlobeProp type={spot.boy ? 'sunbatherBoy' : 'sunbather'} variant={spot.variant} umbrella={spot.umbrella} seed={spot.seed} />
        </group>
      ))}
    </>
  )
}
