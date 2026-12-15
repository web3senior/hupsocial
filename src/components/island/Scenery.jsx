'use client'

/**
 * @file components/island/Scenery.jsx
 * @description Everything that stays put on Hup Island, drawn in the Hup Globes look: toon
 * shading in soft bands, an ink outline round every solid thing, the globes' pastel beach palette,
 * and the globes' sea (flat turquoise deepening to blue, a white lap of foam at the shore and
 * bands of wave lines rolling in). Props: ringed palms with arching fronds, round trees, striped
 * umbrellas and towels, straw huts, rocks, glowing magic mushrooms (MagicMushrooms), the waterfall (Waterfall), Fabian Vogelsteller's statue (VogelstellerStatue), starfish, beach
 * balls, wooden bridges out to the plots, the lighthouse rock and the club's island, a pier, the lighthouse, the pirates' island (PirateIsland), the Hup Club (HupClub), and "hup.social" written in the sand where visitors arrive. Repeated props are
 * instanced, outlines included, so the island draws in a handful of calls.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { loadIslandFont } from './islandFont'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BRIDGES, CLUB_BRIDGE, COVE_DOCK, COVE_PATCH, CREEK_DEPTH, PATH_WIDTH, PIER, SPAWN, creekCut, deckHeight, heightAt, islandProps, miniInland, pathDistance, volcanoRadius } from './terrain'
import { PALETTE, gradientMap, landColor, outline, toon } from './toon'
import { GlobeProp } from './DecorObject'
import Boats from './Boats'
import PirateShip from './PirateShip'
import PirateIsland from './PirateIsland'
import HupClub from './HupClub'
import Gulls from './Gulls'
import SeaLife from './SeaLife'
import BeachPriceBoards from './BeachPriceBoards'
import { makePalmFrond } from './palmFrond'
import MagicMushrooms from './MagicMushrooms'
import BananaGrove from './BananaGrove'
import BeachWalkers from './BeachWalkers'
import YogaClass from './YogaClass'
import Farmstead from './Farmstead'
import Waterfall from './Waterfall'
import Volcano from './Volcano'
import VogelstellerStatue from './VogelstellerStatue'
import LighthouseBeam from './LighthouseBeam'
import { lawnTexture } from './lawnTexture'
import { SEA_UNIFORMS, SKY_UNIFORMS, SUN_DIRECTION } from './daylight'
import { SEASON_UNIFORMS } from './season'
import AdBoard from './AdBoard'
import FloatingBathers from './FloatingBathers'

// --- Building blocks ---

/** A mesh with its ink outline; `snow` lets its top whiten in a snowy season. */
function Solid({ geometry, color, position, rotation, cast = true, line = true, snow = false }) {
  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={geometry} material={toon(color, { snow })} castShadow={cast} receiveShadow />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

/**
 * One instanced mesh, and its outline, placed from a list of matrices. Foliage passes
 * `receive={false}`: shadows from other leaves break up a round crown into jagged speckle, and the
 * toon ramp already shapes it. `snow` lets their tops whiten in a snowy season.
 */
function Instances({ geometry, color, matrices, cast = true, line = true, receive = true, snow = false }) {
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
      <instancedMesh ref={body} args={[geometry, toon(color, { snow }), matrices.length]} castShadow={cast} receiveShadow={receive} />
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

const craterRock = new THREE.Color('#413733')
const crateredGlow = new THREE.Color('#e0662a')
const summitRock = new THREE.Color('#9c5f3c')
const forestGreen = new THREE.Color('#467d4b')
const dirt = new THREE.Color('#c9a26a')
const creekBed = new THREE.Color('#b8a274')
// The mini islands' golden sand: deeper toward the water, sun-bright on top
const duneRim = new THREE.Color('#f2bd5c')
const duneTop = new THREE.Color('#fcdc84')

/** Whether a point is near enough the dirt paths (which all run on the volcano's south side) to look. */
const nearPaths = (x, z) => x > -26 && x < 20 && z > -18 && z < 56

const SWASH_VERTEX = /* glsl */ `
  #include <project_vertex>
  vLandWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vDune = aDune;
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
  // The sea floor, seen through the clear shallows: soft ripples in the sand, and sunlight playing
  // over it in a drifting net of caustics, both fading out as the water deepens
  if (vLandWorld.y < -0.03) {
    vec2 p = vLandWorld.xz;
    float fade = 1.0 - smoothstep(0.4, 4.0, -vLandWorld.y);
    float ripple = sin(p.x * 1.9 + p.y * 0.7 + valueNoise(p * 0.35) * 6.0);
    diffuseColor.rgb *= 1.0 + ripple * 0.05 * fade;
    float c1 = valueNoise(p * 1.5 + vec2(uTime * 0.32, uTime * 0.21));
    float c2 = valueNoise(p * 1.9 - vec2(uTime * 0.24, -uTime * 0.29));
    float caustic = pow(1.0 - abs(c1 - c2), 14.0);
    diffuseColor.rgb += uFoam * caustic * 0.2 * fade;
  }
  // The lawn, on the green only (sand and rock have no green lead over red and blue): fine blades
  // from the painted tile, laid two ways (the second turned, swapped in by broad noise) so the
  // tile never shows its repeat, under soft patches a shade lighter and warmer. Bright blade tips
  // warm toward yellow, as sunlit grass does
  {
    vec2 p = vLandWorld.xz;
    float green = smoothstep(0.015, 0.08, diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * smoothstep(0.85, 1.2, vLandWorld.y);
    float broad = valueNoise(p * 0.07 + 3.1) * 0.65 + valueNoise(p * 0.21 - 1.7) * 0.35;
    float light = smoothstep(0.5, 0.64, broad);
    vec2 tile = p / LAWN_TILE;
    float first = texture2D(uLawn, tile).r;
    float second = texture2D(uLawn, mat2(0.8, -0.6, 0.6, 0.8) * tile * 1.17 + 0.37).r;
    float blade = mix(first, second, smoothstep(0.35, 0.65, valueNoise(p * 0.11 + 7.7))) * 2.0;
    // A leaf green a little lighter than the trees' crowns, keeping some of the height's own tint
    vec3 base = mix(diffuseColor.rgb, LAWN_GREEN, 0.75);
    vec3 lawn = base * blade * mix(vec3(1.0), vec3(1.04, 1.03, 0.88), smoothstep(1.0, 1.5, blade));
    lawn *= mix(vec3(0.95, 0.97, 0.94), vec3(1.07, 1.06, 0.95), light);
    diffuseColor.rgb = mix(diffuseColor.rgb, lawn, green);
  }
  // The mini islands' golden sand: long wind-swept streaks a shade deeper and warmer, laid
  // across the island in one direction like drifts blown off the sea, over soft sunlit patches;
  // all fading out into the wet sand at the waterline
  if (vDune > 0.001) {
    vec2 p = vLandWorld.xz;
    vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
    float dry = smoothstep(0.12, 0.5, vLandWorld.y) * vDune;
    float warp = valueNoise(p * 0.09 + 5.3) * 5.0;
    float streak = valueNoise(vec2(q.x * 0.11, q.y * 0.95 + warp));
    float band = smoothstep(0.52, 0.62, streak) * (1.0 - smoothstep(0.8, 0.94, streak));
    band *= smoothstep(0.3, 0.6, valueNoise(q * 0.16 - 2.4));
    float sun = smoothstep(0.45, 0.75, valueNoise(p * 0.12 + 9.1));
    diffuseColor.rgb *= mix(vec3(1.0), vec3(1.04, 1.03, 0.96), sun * dry);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.95, 0.83, 0.66), band * 0.9 * dry);
  }
  // Snow, while a season lays it (season.js): over everything above the wet sand, in soft drifts
  // that close up as it deepens, a little bluer in the hollows of the drift noise
  if (uSnow > 0.001) {
    vec2 p = vLandWorld.xz;
    float drift = valueNoise(p * 0.16 + 11.3) * 0.6 + valueNoise(p * 0.85 - 4.2) * 0.4;
    float above = smoothstep(0.32, 0.8, vLandWorld.y);
    float cover = above * smoothstep(0.1, 0.5, uSnow + (drift - 0.5) * 0.7);
    vec3 snow = mix(vec3(0.85, 0.9, 0.98), vec3(1.0), smoothstep(0.25, 0.75, drift));
    diffuseColor.rgb = mix(diffuseColor.rgb, snow, cover * min(1.0, uSnow * 1.2));
  }
`

// How many metres one painted tile of lawn covers
const LAWN_TILE = '2.2'
// The lawn's green (linear), about #6ca652: near the trees' crowns, a shade lighter
const LAWN_GREEN = (() => {
  const { r, g, b } = new THREE.Color('#6ca652')
  return `vec3(${r.toFixed(4)}, ${g.toFixed(4)}, ${b.toFixed(4)})`
})()

let land = null
/** The land's toon material, with the swash and wet sand drawn in at the waterline. */
const landMaterial = () => {
  if (!land) {
    land = new THREE.MeshToonMaterial({ color: '#ffffff', vertexColors: true, gradientMap: gradientMap() })
    land.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uTime: SEA_UNIFORMS.uTime, uShallow: SEA_UNIFORMS.uShallow, uFoam: SEA_UNIFORMS.uFoam, uLawn: { value: lawnTexture() }, uSnow: SEASON_UNIFORMS.uSnow })
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'attribute float aDune;\nvarying float vDune;\nvarying vec3 vLandWorld;\nvoid main() {').replace('#include <project_vertex>', SWASH_VERTEX)
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `uniform float uTime;\nvarying float vDune;\nuniform vec3 uShallow;\nuniform vec3 uFoam;\nuniform sampler2D uLawn;\nuniform float uSnow;\n#define LAWN_TILE ${LAWN_TILE}\n#define LAWN_GREEN ${LAWN_GREEN}\nvarying vec3 vLandWorld;\n${NOISE_GLSL}\nvoid main() {`,
        )
        .replace('#include <color_fragment>', SWASH_FRAGMENT)
    }
    land.customProgramCacheKey = () => 'hup-land-swash-lawn-dunes-snow'
  }
  return land
}

/** The land and sea floor over a square `size` across round (x, z): the main island's tile, or the pirates' island's patch. */
function Land({ x = 0, z = 0, size = TILE, segments = 300 }) {
  const geometry = useMemo(() => {
    const plane = new THREE.PlaneGeometry(size, size, segments, segments)
    plane.rotateX(-Math.PI / 2)
    plane.translate(x, 0, z)
    const position = plane.attributes.position
    const colors = new Float32Array(position.count * 3)
    const dunes = new Float32Array(position.count)
    const color = new THREE.Color()
    const sand = new THREE.Color()
    for (let i = 0; i < position.count; i++) {
      const height = heightAt(position.getX(i), position.getZ(i))
      position.setY(i, height)
      landColor(height, color)
      // The mini islands: golden sand all over, in place of the main island's grass
      const inland = miniInland(position.getX(i), position.getZ(i))
      if (inland > -1.5) {
        const dune = THREE.MathUtils.smoothstep(inland, -1.5, 0.6)
        color.lerp(sand.copy(duneRim).lerp(duneTop, THREE.MathUtils.smoothstep(inland, 0.5, 4)), dune)
        dunes[i] = dune
      }
      const radius = volcanoRadius(position.getX(i), position.getZ(i))
      if (radius < 1) {
        // Green slopes, a bare brown cone above them, dark rock in the crater and lava's glow on its floor
        color.lerp(forestGreen, 1 - THREE.MathUtils.smoothstep(radius, 0.65, 1))
        color.lerp(summitRock, 1 - THREE.MathUtils.smoothstep(radius, 0.46, 0.6))
        color.lerp(craterRock, 1 - THREE.MathUtils.smoothstep(radius, 0.18, 0.26))
        color.lerp(crateredGlow, 1 - THREE.MathUtils.smoothstep(radius, 0.1, 0.17))
      }
      // The dirt paths, soft at their edges
      if (nearPaths(position.getX(i), position.getZ(i))) {
        const away = pathDistance(position.getX(i), position.getZ(i))
        color.lerp(dirt, 1 - THREE.MathUtils.smoothstep(away, PATH_WIDTH / 2 - 0.4, PATH_WIDTH / 2 + 0.5))
      }
      // The creek's sandy bed, seen through its water
      const cut = creekCut(position.getX(i), position.getZ(i))
      if (cut > 0) color.lerp(creekBed, Math.min(1, (cut / CREEK_DEPTH) * 1.4))
      color.toArray(colors, i * 3)
    }
    plane.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    plane.setAttribute('aDune', new THREE.BufferAttribute(dunes, 1))
    plane.computeVertexNormals()
    return plane
  }, [x, z, size, segments])
  useLayoutEffect(() => () => geometry.dispose(), [geometry])
  return <mesh geometry={geometry} material={landMaterial()} receiveShadow />
}

// --- Sea: the globes' water, with depth read from the island's shape ---

const TILE = 380
const DEPTH_RES = 320
const MAX_DEPTH = 6

/** The pirates' island's patch of land: about the main tile's grain, a little finer. */
const COVE_SEGMENTS = 64
const COVE_DEPTH_RES = 72

/** How deep the water is across a square `size` across round (cx, cz), as a texture the sea shader reads. */
function depthTexture(cx = 0, cz = 0, size = TILE, res = DEPTH_RES) {
  const data = new Uint8Array(res * res)
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const x = cx + (i / (res - 1) - 0.5) * size
      const z = cz + (j / (res - 1) - 0.5) * size
      data[j * res + i] = Math.round((Math.min(MAX_DEPTH, Math.max(0, -heightAt(x, z))) / MAX_DEPTH) * 255)
    }
  }
  const texture = new THREE.DataTexture(data, res, res, THREE.RedFormat)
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
  uniform sampler2D uCoveDepth;
  uniform vec3 uCove;
  uniform float uMaxDepth;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  ${NOISE_GLSL}
  void main() {
    vec2 uv = vWorld.xz / uTile + 0.5;
    bool inside = uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0;
    float d = inside ? texture2D(uDepth, uv).r * uMaxDepth : uMaxDepth;
    // The pirates' island has its own patch of depths, far out past the main tile
    vec2 coveUv = (vWorld.xz - uCove.xy) / uCove.z + 0.5;
    if (coveUv.x > 0.0 && coveUv.x < 1.0 && coveUv.y > 0.0 && coveUv.y < 1.0) d = texture2D(uCoveDepth, coveUv).r * uMaxDepth;
    vec2 p = vWorld.xz;
    float slow = valueNoise(p * 0.35 + vec2(uTime * 0.05, -uTime * 0.04));
    float fine = valueNoise(p * 1.3 - uTime * 0.12);
    vec3 color = mix(uShallow, uDeep, smoothstep(0.3, 4.5, d));
    // Clear shallows: near the shore the water thins, so the sea floor and its life (SeaLife) show
    // through; a few metres down it closes up into the open sea's solid blue
    float body = mix(0.35, 1.0, smoothstep(0.5, 5.0, d));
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
    float white = clamp(foam * 0.85 + trail * 0.45 + wave * 0.3 + glint, 0.0, 1.0);
    color = mix(color, uFoam, white);
    // Foam and wave lines stay solid on top of the clear water
    gl_FragColor = vec4(color, max(body, white));
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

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
            uCoveDepth: { value: null },
            uCove: { value: new THREE.Vector3(COVE_PATCH.x, COVE_PATCH.z, COVE_PATCH.size) },
            uMaxDepth: { value: MAX_DEPTH },
          },
        ]),
        vertexShader: WATER_VERTEX,
        fragmentShader: WATER_FRAGMENT,
        fog: true,
        // See-through in the shallows (it still writes depth, so nothing under it draws over it)
        transparent: true,
      }),
    [],
  )
  useEffect(() => {
    const texture = depthTexture()
    const cove = depthTexture(COVE_PATCH.x, COVE_PATCH.z, COVE_PATCH.size, COVE_DEPTH_RES)
    // Its colours are island time's, shared with DayNight (merge above would have copied them)
    Object.assign(sea.current.material.uniforms, SEA_UNIFORMS)
    sea.current.material.uniformsNeedUpdate = true
    sea.current.material.uniforms.uDepth.value = texture
    sea.current.material.uniforms.uCoveDepth.value = cove
    return () => {
      texture.dispose()
      cove.dispose()
      material.dispose()
    }
  }, [material])
  useFrame((_, delta) => {
    sea.current.material.uniforms.uTime.value += delta
  })
  return (
    // First of the see-through things, so beams, glows and writing over the water blend onto it
    <mesh ref={sea} rotation-x={-Math.PI / 2} position-y={0.02} material={material} renderOrder={-1}>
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
      <Instances geometry={geometry.frond} color={PALETTE.foliage} matrices={parts.fronds} receive={false} snow />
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
      <Instances geometry={geometry.puff} color={PALETTE.meadow} matrices={parts.light} receive={false} snow />
      <Instances geometry={geometry.puff2} color={PALETTE.foliageDark} matrices={parts.dark} receive={false} snow />
    </>
  )
}

const UMBRELLA_COLORS = ['#ff7b8b', '#ffb347', '#5fc8ff', '#a98bff', '#5fd39a']

/** Whether a sunbather's towel lies clear of where the club island's bridge comes ashore (the one that didn't is left out). */
const clearOfClubBridge = ({ x, z }) => {
  const { start, end, width } = CLUB_BRIDGE
  const dx = end.x - start.x
  const dz = end.z - start.z
  const t = Math.max(0, Math.min(1, ((x - start.x) * dx + (z - start.z) * dz) / (dx * dx + dz * dz)))
  return Math.hypot(x - start.x - dx * t, z - start.z - dz * t) > width / 2 + 1.4
}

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
  return <Instances geometry={geometry} color={PALETTE.rock} matrices={matrices} snow />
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
      <Solid geometry={geometry.roof} color="#eab25c" position={[0, 3.9, 0]} rotation={[0, Math.PI / 4, 0]} snow />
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

// An arched bridge: planks this long along it (with a gap between), posts this far apart, the top and
// middle rails this high over the planks, and the end posts down into the shore this deep
const PLANK = 0.5
const BALUSTER_GAP = 1.4
const RAIL = [1, 0.5]
const FOOTING = 2.5

/** A box `thick` wide and `tall` high from point `a` to point `b` (Vector3s), its top edge along them. */
const beam = (a, b, thick, tall) => {
  const length = a.distanceTo(b)
  const box = new THREE.BoxGeometry(thick, tall, length)
  box.translate(0, -tall / 2, 0)
  const middle = a.clone().add(b).multiplyScalar(0.5)
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize())
  return box.applyMatrix4(new THREE.Matrix4().compose(middle, turn, new THREE.Vector3(1, 1, 1)))
}

/** A post `thick` square from `bottom` up to `top`, at (x, z). */
const post = (x, z, bottom, top, thick) => new THREE.BoxGeometry(thick, top - bottom, thick).translate(x, (top + bottom) / 2, z)

/**
 * A wooden footbridge arched over the water (terrain's `deckHeight`), in the bridge's own frame
 * (along +z, centred): planks across two curved side beams, posts with a top and a middle rail
 * along both sides, and stout end posts down into the shore. High enough in the middle to row under.
 * Two merged meshes, light planks and dark timber, so thirty bridges stay cheap to draw.
 */
function ArchBridge({ deck }) {
  const dx = deck.end.x - deck.start.x
  const dz = deck.end.z - deck.start.z
  const length = Math.hypot(dx, dz)
  const angle = Math.atan2(dx, dz)
  const geometry = useMemo(() => {
    const at = (z) => deckHeight(deck, z / length + 0.5)
    const edge = deck.width / 2 - 0.1
    // Planks across, each tilted to the arch where it lies
    const planks = []
    const count = Math.max(2, Math.round(length / PLANK))
    for (let i = 0; i < count; i++) {
      const z = -length / 2 + ((i + 0.5) / count) * length
      const step = length / count
      const slope = Math.atan2(at(z + step / 2) - at(z - step / 2), step)
      planks.push(new THREE.BoxGeometry(deck.width, 0.1, step - 0.05).rotateX(-slope).translate(0, at(z) - 0.05, z))
    }
    // Timber: the side beams and the rails follow the arch in short straight runs
    const timber = []
    const runs = Math.max(8, Math.round(length / 0.8))
    for (let i = 0; i < runs; i++) {
      const z0 = -length / 2 + (i / runs) * length
      const z1 = -length / 2 + ((i + 1) / runs) * length
      for (const side of [-1, 1]) {
        const x = side * edge
        const point = (z, lift) => new THREE.Vector3(x, at(z) + lift, z)
        timber.push(beam(point(z0, -0.08), point(z1, -0.08), 0.2, 0.32))
        timber.push(beam(point(z0, RAIL[0]), point(z1, RAIL[0]), 0.14, 0.12))
        timber.push(beam(point(z0, RAIL[1]), point(z1, RAIL[1]), 0.08, 0.08))
      }
    }
    // Posts along both sides, the end ones thicker, taller and footed in the shore
    const posts = Math.max(2, Math.round(length / BALUSTER_GAP))
    for (let i = 0; i <= posts; i++) {
      const z = -length / 2 + (i / posts) * length
      const end = i === 0 || i === posts
      for (const side of [-1, 1]) {
        const x = side * edge
        if (end) {
          timber.push(post(x, z, -FOOTING, at(z) + RAIL[0] + 0.25, 0.26))
          timber.push(post(x, z, at(z) + RAIL[0] + 0.25, at(z) + RAIL[0] + 0.33, 0.34))
        } else timber.push(post(x, z, at(z) - 0.3, at(z) + RAIL[0] + 0.08, 0.13))
      }
    }
    const merged = { planks: mergeGeometries(planks), timber: mergeGeometries(timber) }
    ;[...planks, ...timber].forEach((part) => part.dispose())
    return merged
  }, [deck, length])
  useEffect(() => () => Object.values(geometry).forEach((g) => g.dispose()), [geometry])
  return (
    <group position={[(deck.start.x + deck.end.x) / 2, 0, (deck.start.z + deck.end.z) / 2]} rotation-y={angle}>
      <Solid geometry={geometry.planks} color={PALETTE.wood} />
      <Solid geometry={geometry.timber} color={PALETTE.woodDark} />
    </group>
  )
}

function Lighthouse({ at }) {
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
      <LighthouseBeam at={at} lamp={11.9} />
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
      <Land x={COVE_PATCH.x} z={COVE_PATCH.z} size={COVE_PATCH.size} segments={COVE_SEGMENTS} />
      <Sea />
      <SeaLife />
      <FloatingBathers />
      <SandWriting />
      <BeachPriceBoards />
      <AdBoard />
      <Palms palms={props.palms} />
      <Palms palms={props.sandbankPalms} />
      <Palms palms={props.covePalms} />
      <Palms palms={props.clubPalms} />
      <Trees trees={props.trees} />
      <BananaGrove />
      <BeachWalkers />
      <YogaClass />
      <HupClub />
      {props.umbrellas.map((spot, i) => <Umbrella key={i} spot={spot} color={UMBRELLA_COLORS[i % UMBRELLA_COLORS.length]} />)}
      <Rocks rocks={props.rocks} />
      <MagicMushrooms patches={props.mushrooms} />
      {props.farm && <Farmstead farm={props.farm} />}
      <Waterfall />
      <Volcano />
      <VogelstellerStatue />
      <Starfish spots={props.starfish} />
      <Balls spots={props.balls} />
      {props.huts.map((hut, i) => <Hut key={i} hut={hut} />)}
      {[...BRIDGES, CLUB_BRIDGE].map((bridge, i) => (
        <ArchBridge key={i} deck={bridge} />
      ))}
      <Deck deck={PIER} />
      <Deck deck={COVE_DOCK} />
      <Lighthouse at={props.lighthouse} />
      <Boats />
      <PirateShip />
      <PirateIsland />
      {/* Lying along the shore: a towel's length (its local x) turned onto the beach's tangent */}
      {props.sunbathers.filter(clearOfClubBridge).map((spot) => (
        <group key={spot.seed} position={[spot.x, spot.y - 0.02, spot.z]} rotation-y={Math.atan2(-Math.cos(spot.angle), -Math.sin(spot.angle)) + (spot.turn - Math.PI) * 0.08}>
          <GlobeProp type={spot.boy ? 'sunbatherBoy' : 'sunbather'} variant={spot.variant} umbrella={spot.umbrella} seed={spot.seed} />
        </group>
      ))}
    </>
  )
}
