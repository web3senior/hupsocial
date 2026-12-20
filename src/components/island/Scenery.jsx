'use client'

/**
 * @file components/island/Scenery.jsx
 * @description Everything that stays put on Hup Island, drawn with toon
 * shading in soft bands, selective ink outlines, warm foliage and golden sand,
 * and the globes' sea (flat turquoise deepening to blue, a soft edge of foam at the shore and
 * bands of wave lines rolling in). Props: ringed palms with arching fronds, round trees, striped
 * umbrellas and towels, cottages, rocks, glowing magic mushrooms (MagicMushrooms), the waterfall (Waterfall), Fabian Vogelsteller's statue (VogelstellerStatue), starfish, beach
 * balls, the mini islands' lawns and beaches with their grass tufts and surf rocks, wooden bridges out to the plots, the lighthouse rock and the club's island (with a round landing where two cross), a pier, the lighthouse, the pirates' island (PirateIsland), the Hup Club (HupClub), and "hup.social" written in the sand where visitors arrive. Repeated props are
 * instanced, outlines included, so the island draws in a handful of calls.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { loadIslandFont } from './islandFont'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { BRIDGES, CLUB_BRIDGE, COVE_DOCK, CREEK_DEPTH, CROSSINGS, PIER, SEA_SURFACE, SPAWN, creekCut, deckHeight, heightAt, islandProps, miniGround, volcanoRadius } from './terrain'
import { COVE_TILE, MAIN_TILE, SHORE_DEPTH_GLSL, shorelineTile } from './shoreline'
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
import { THEMES, miniIslands, themeFor } from './miniIslands'
import { cottage, daisy, lighthouseTrim, outcrop, tint } from './sceneryModels'
import { disposeModel } from './modelPieces'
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
import { HILLSIDE, clearDigSites, groundCover, onGreenSlope, surfaceTexture } from './islandSurface'
import { SEA_UNIFORMS, SKY_UNIFORMS, SUN_DIRECTION, tickClock } from './daylight'
import { SEASON_UNIFORMS } from './season'
import AdBoard from './AdBoard'

// --- Building blocks ---

/** A mesh with its ink outline; `snow` lets its top whiten in a snowy season. */
function Solid({ geometry, color, position, rotation, cast = true, line = true, snow = false }) {
  return (
    <group position={position} rotation={rotation}>
      <mesh geometry={geometry} material={toon(color, { snow, vertexColors: geometry.hasAttribute('color') })} castShadow={cast} receiveShadow />
      {line && <mesh geometry={geometry} material={outline(color)} />}
    </group>
  )
}

/**
 * One instanced mesh, and its outline, placed from a list of matrices. Foliage passes
 * `receive={false}`: shadows from other leaves break up a round crown into jagged speckle, and the
 * toon ramp already shapes it. `snow` lets their tops whiten in a snowy season.
 */
export function Instances({ geometry, color, matrices, cast = true, line = true, receive = true, snow = false, range }) {
  const body = useRef(null)
  const hull = useRef(null)
  useLayoutEffect(() => {
    for (const mesh of [body.current, hull.current]) {
      if (!mesh) continue
      mesh.count = matrices.length
      matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix))
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
    }
  }, [matrices])
  useLayoutEffect(() => () => geometry.dispose(), [geometry])
  if (!matrices.length) return null
  return (
    <>
      {range && <NearbyInstances body={body} hull={hull} matrices={matrices} range={range} />}
      <instancedMesh ref={body} args={[geometry, toon(color, { snow, vertexColors: geometry.hasAttribute('color') }), matrices.length]} castShadow={cast} receiveShadow={receive} />
      {line && <instancedMesh ref={hull} args={[geometry, outline(color), matrices.length]} />}
    </>
  )
}

// For tiny shore details only. Keep the original bounds for frustum culling,
// but compact the visible instances when the camera travels two metres.
function NearbyInstances({ body, hull, matrices, range }) {
  const last = useRef(new THREE.Vector3(Infinity, Infinity, Infinity))
  useLayoutEffect(() => {
    last.current.setScalar(Infinity)
  }, [matrices, range])
  useFrame(({ camera }) => {
    const position = camera.position
    if (last.current.distanceToSquared(position) < 4) return
    last.current.copy(position)
    let count = 0
    for (const matrix of matrices) {
      const m = matrix.elements
      const d2 = (m[12] - position.x) ** 2 + (m[13] - position.y) ** 2 + (m[14] - position.z) ** 2
      if (d2 > range * range) continue
      body.current.setMatrixAt(count, matrix)
      hull.current?.setMatrixAt(count, matrix)
      count++
    }
    for (const mesh of [body.current, hull.current]) {
      if (!mesh) continue
      mesh.count = count
      mesh.instanceMatrix.needsUpdate = true
    }
  })
  return null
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

const forestGreen = new THREE.Color('#569039')
const creekBed = new THREE.Color('#b8a274')
// The mini islands' golden beaches: deeper toward the water, sun-bright up by the lawn
const duneRim = new THREE.Color('#f2bd5c')
const duneTop = new THREE.Color('#ffde93')
const meadowTints = new Map(THEMES.map(theme => [theme, new THREE.Color(theme.grass)]))
/** How far either side of a mini island's lawn edge the painter tells the shader about, in metres. */
const TURF_SPAN = 4

const SWASH_VERTEX = /* glsl */ `
  #include <project_vertex>
  vLandWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vIsle = aIsle;
`

// Wet sand stays locked to the beach. Only the sea paints foam, so there is
// no second bright edge travelling across the sand under the walker's feet.
const SWASH_FRAGMENT = /* glsl */ `
  #include <color_fragment>
  float beachHeight = vLandWorld.y - ${SEA_SURFACE};
  if (beachHeight < 0.3) {
    vec2 p = vLandWorld.xz;
    float grain = (valueNoise(p * 0.9) - 0.5) * 0.035;
    float wet = 1.0 - smoothstep(0.01, 0.23, beachHeight + grain);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.9, 0.8, 0.7), wet);
    float film = 1.0 - smoothstep(-0.1, 0.08, beachHeight);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55 + uShallow * 0.5, film * 0.6);
  }
  // The sea floor, seen through the clear shallows: soft ripples in the sand, and sunlight playing
  // over it in a drifting net of caustics, both fading out as the water deepens
  if (beachHeight < -0.15) {
    vec2 p = vLandWorld.xz;
    float fade = smoothstep(0.15, 0.55, -beachHeight) * (1.0 - smoothstep(0.55, 4.0, -beachHeight));
    float ripple = sin(p.x * 1.9 + p.y * 0.7 + valueNoise(p * 0.35) * 6.0);
    diffuseColor.rgb *= 1.0 + ripple * 0.05 * fade;
    float c1 = valueNoise(p * 1.5 + vec2(uTime * 0.32, uTime * 0.21));
    float c2 = valueNoise(p * 1.9 - vec2(uTime * 0.24, -uTime * 0.29));
    float caustic = pow(1.0 - abs(c1 - c2), 14.0);
    diffuseColor.rgb += uFoam * caustic * 0.2 * fade;
  }
  // The mini islands: a lawn on a low bank, ringed by golden beach. The lawn's edge is drawn here,
  // finer than the ground's mesh: a line that wanders and breaks into scallops, with little patches
  // of grass spilling out past it and a soft shade on the sand just below the bank. On the beach,
  // long wind-swept streaks a shade deeper, laid one way like drifts blown off the sea, over soft
  // sunlit patches, and here and there a pale shell; all fading out into the wet sand at the waterline
  float isleTurf = 0.0;
  float isleEdge = -4.0;
  if (vIsle.x > 0.001) {
    vec2 p = vLandWorld.xz;
    isleEdge = vIsle.y + (valueNoise(p * 0.45 + 2.7) - 0.5) * 0.9 + (valueNoise(p * 1.7 - 4.1) - 0.5) * 0.4;
    float aa = max(fwidth(isleEdge), 0.02);
    float spill = smoothstep(0.66, 0.74, valueNoise(p * 2.2 + 1.3)) * (1.0 - smoothstep(0.0, 0.8, -isleEdge));
    isleTurf = max(smoothstep(-aa, aa, isleEdge), spill) * vIsle.x;
    float sand = (1.0 - isleTurf) * vIsle.x;
    vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p;
    float dry = smoothstep(0.12, 0.45, vLandWorld.y) * sand;
    float warp = valueNoise(p * 0.09 + 5.3) * 5.0;
    float streak = valueNoise(vec2(q.x * 0.11, q.y * 0.95 + warp));
    float band = smoothstep(0.52, 0.62, streak) * (1.0 - smoothstep(0.8, 0.94, streak));
    band *= smoothstep(0.3, 0.6, valueNoise(q * 0.16 - 2.4));
    float sun = smoothstep(0.45, 0.75, valueNoise(p * 0.12 + 9.1));
    diffuseColor.rgb *= mix(vec3(1.0), vec3(1.04, 1.03, 0.96), sun * dry);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.95, 0.83, 0.66), band * 0.9 * dry);
    vec2 cell = floor(p * 1.3);
    float pick = hash2(cell + 17.0);
    vec2 spot = (cell + 0.2 + 0.6 * vec2(hash2(cell + 3.1), hash2(cell + 5.9))) / 1.3;
    float shell = (1.0 - smoothstep(0.035, 0.06, length(p - spot))) * step(0.955, pick) * (1.0 - smoothstep(0.03, 0.08, fwidth(p.x)));
    diffuseColor.rgb = mix(diffuseColor.rgb, pick > 0.985 ? vec3(1.0, 0.7, 0.66) : vec3(1.0, 0.96, 0.88), shell * dry);
    diffuseColor.rgb *= mix(1.0, 0.86, (1.0 - smoothstep(0.0, 0.45, -isleEdge)) * sand);
    // On the grass, the vertex paint is the meadow tint for this island.
    vec3 meadow = mix(LAWN_GREEN, diffuseColor.rgb, smoothstep(0.0, 1.4, isleEdge) * 0.74);
    diffuseColor.rgb = mix(diffuseColor.rgb, meadow, isleTurf);
  }
  // The lawn, on the green only (sand and rock have no green lead over red and blue): fine blades
  // from the painted tile, laid two ways (the second turned, swapped in by broad noise) so the
  // tile never shows its repeat, under soft patches a shade lighter and warmer. Bright blade tips
  // warm toward yellow, as sunlit grass does. A mini island's lawn has it at any height
  {
    vec2 p = vLandWorld.xz;
    float green = smoothstep(0.015, 0.08, diffuseColor.g - max(diffuseColor.r, diffuseColor.b)) * max(smoothstep(0.85, 1.2, vLandWorld.y), isleTurf);
    float broad = valueNoise(p * 0.07 + 3.1) * 0.65 + valueNoise(p * 0.21 - 1.7) * 0.35;
    float light = smoothstep(0.5, 0.64, broad);
    vec2 tile = p / LAWN_TILE;
    float first = texture2D(uLawn, tile).r;
    float second = texture2D(uLawn, mat2(0.8, -0.6, 0.6, 0.8) * tile * 1.17 + 0.37).r;
    float blade = mix(first, second, smoothstep(0.35, 0.65, valueNoise(p * 0.11 + 7.7))) * 2.0;
    // A leaf green a little lighter than the trees' crowns, keeping some of the height's own tint
    vec3 base = mix(diffuseColor.rgb, LAWN_GREEN, 0.75 - 0.67 * isleTurf);
    vec3 lawn = base * blade * mix(vec3(1.0), vec3(1.04, 1.03, 0.88), smoothstep(1.0, 1.5, blade));
    lawn *= mix(vec3(0.95, 0.97, 0.94), vec3(1.07, 1.06, 0.95), light);
    diffuseColor.rgb = mix(diffuseColor.rgb, lawn, green);
  }
  // Over a mini island's lawn: a darker lip of turf along its edge, as if cut, and little flowers,
  // white, yellow and pink, dotted over it away from the edge (gone where they'd be under a pixel)
  if (isleTurf > 0.001) {
    vec2 p = vLandWorld.xz;
    diffuseColor.rgb *= mix(1.0, 0.8, (1.0 - smoothstep(0.0, 0.5, isleEdge)) * isleTurf);
    vec2 cell = floor(p * 1.1);
    float pick = hash2(cell + 41.0);
    vec2 spot = (cell + 0.25 + 0.5 * vec2(hash2(cell + 8.3), hash2(cell + 2.6))) / 1.1;
    float bloom = (1.0 - smoothstep(0.05, 0.085, length(p - spot))) * step(0.93, pick) * smoothstep(0.6, 1.2, isleEdge) * (1.0 - smoothstep(0.03, 0.08, fwidth(p.x)));
    vec3 petal = pick > 0.98 ? vec3(1.0, 0.45, 0.55) : pick > 0.955 ? vec3(1.0, 0.82, 0.25) : vec3(1.0, 0.98, 0.94);
    diffuseColor.rgb = mix(diffuseColor.rgb, petal, bloom * isleTurf);
  }
  ${HILLSIDE}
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
/** The land's toon material, with wet sand drawn in at the waterline. */
const landMaterial = () => {
  if (!land) {
    land = new THREE.MeshToonMaterial({ color: '#ffffff', vertexColors: true, gradientMap: gradientMap() })
    const surface = surfaceTexture()
    land.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { uTime: SEA_UNIFORMS.uTime, uShallow: SEA_UNIFORMS.uShallow, uFoam: SEA_UNIFORMS.uFoam, uLawn: { value: lawnTexture() }, uSurface: { value: surface }, uSnow: SEASON_UNIFORMS.uSnow })
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'attribute vec3 aIsle;\nvarying vec3 vIsle;\nvarying vec3 vLandWorld;\nvoid main() {').replace('#include <project_vertex>', SWASH_VERTEX)
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `uniform float uTime;\nvarying vec3 vIsle;\nuniform sampler2D uSurface;\nuniform vec3 uShallow;\nuniform vec3 uFoam;\nuniform sampler2D uLawn;\nuniform float uSnow;\n#define LAWN_TILE ${LAWN_TILE}\n#define LAWN_GREEN ${LAWN_GREEN}\nvarying vec3 vLandWorld;\n${NOISE_GLSL}\nvoid main() {`,
        )
        .replace('#include <color_fragment>', SWASH_FRAGMENT)
    }
    land.customProgramCacheKey = () => 'hup-land-shoreline'
  }
  return land
}

/** Paint one terrain tile and keep its matching depths for the sea. */
function useLand(tile) {
  const landTile = useMemo(() => {
    const { geometry: plane, depth } = shorelineTile(tile)
    const position = plane.attributes.position
    const colors = new Float32Array(position.count * 3)
    // Mini island coverage, distance inside the lawn and fractional volcano radius.
    const isles = new Float32Array(position.count * 3)
    const color = new THREE.Color()
    const sand = new THREE.Color()
    for (let i = 0; i < position.count; i++) {
      const height = position.getY(i)
      landColor(height, color)
      // The mini islands: golden sand, under the lawn the shader lays on their tops
      const isle = miniGround(position.getX(i), position.getZ(i))
      if (isle.inland > -1.5) {
        const ground = THREE.MathUtils.smoothstep(isle.inland, -1.5, 0.6)
        color.lerp(sand.copy(duneRim).lerp(duneTop, THREE.MathUtils.smoothstep(isle.inland, 0.5, 3)), ground)
        if (isle.turf > 0) color.lerp(meadowTints.get(themeFor(isle.plotId)), THREE.MathUtils.smoothstep(isle.turf, 0, 1))
        isles[i * 3] = ground
      }
      isles[i * 3 + 1] = THREE.MathUtils.clamp(isle.turf, -TURF_SPAN, TURF_SPAN)
      const radius = volcanoRadius(position.getX(i), position.getZ(i))
      isles[i * 3 + 2] = radius
      if (radius < 1) color.lerp(forestGreen, 1 - THREE.MathUtils.smoothstep(radius, 0.65, 1))
      // The creek's sandy bed, seen through its water
      const cut = creekCut(position.getX(i), position.getZ(i))
      if (cut > 0) color.lerp(creekBed, Math.min(1, (cut / CREEK_DEPTH) * 1.4))
      color.toArray(colors, i * 3)
    }
    plane.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    plane.setAttribute('aIsle', new THREE.BufferAttribute(isles, 3))
    return { geometry: plane, depth }
  }, [tile])
  useLayoutEffect(() => () => {
    landTile.geometry.dispose()
    landTile.depth.dispose()
  }, [landTile])
  return landTile
}

// --- Sea ---

/** Smooth value noise, shared by the sea and the wet beach. */
const NOISE_GLSL = /* glsl */ `
  float hash2(vec2 p) {
    // Sine-free: sin() of the large inputs a long stay builds up loses precision on many GPUs and
    // the noise turns blocky and steppy
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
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
  uniform float uNight;
  uniform vec3 uSunDir;
  uniform vec3 uHorizon;
  uniform vec3 uShallow;
  uniform vec3 uDeep;
  uniform vec3 uFoam;
  uniform highp sampler2D uDepth;
  uniform float uTile;
  uniform highp sampler2D uCoveDepth;
  uniform vec3 uCove;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  ${NOISE_GLSL}
  ${SHORE_DEPTH_GLSL}
  void main() {
    vec2 uv = vWorld.xz / uTile + 0.5;
    vec2 coveUv = (vWorld.xz - uCove.xy) / uCove.z + 0.5;
    float d = 6.0;
    if (coveUv.x > 0.0 && coveUv.x < 1.0 && coveUv.y > 0.0 && coveUv.y < 1.0) {
      d = shoreDepth(uCoveDepth, coveUv);
    } else if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
      d = shoreDepth(uDepth, uv);
    }
    // At the sand intersection the sea contributes no colour. The gradual
    // fade also covers subpixel changes in depth as the camera moves.
    float cover = smoothstep(0.0, 0.075, d);
    float offshore = smoothstep(0.15, 0.55, d);
    vec2 p = vWorld.xz;
    float slow = valueNoise(p * 0.35 + vec2(uTime * 0.05, -uTime * 0.04));
    float fine = valueNoise(p * 1.3 - uTime * 0.12);
    float reach = max(fwidth(p.x), fwidth(p.y));
    float close = 1.0 - smoothstep(0.16, 0.84, reach);
    vec2 flow = p + vec2(0.7 * slow, 0.3 * fine);
    float swell = sin(flow.x * 0.43 + flow.y * 0.84 - uTime * 1.36 + 4.0 * slow) * close;
    float ripple = sin(flow.y * 2.4 - flow.x * 0.64 + uTime * 1.6 + slow * 2.2);
    vec3 shallows = uShallow * vec3(0.55, 1.27, 0.93);
    vec3 lagoon = uShallow * vec3(0.13, 0.93, 0.87);
    vec3 channel = uDeep * vec3(0.58, 0.76, 1.02);
    vec3 color = mix(shallows, lagoon, smoothstep(0.08, 1.45, d));
    color = mix(color, channel, smoothstep(1.05, 5.85, d + 0.52 * slow));
    float patches = valueNoise(p * 0.078 + 0.07 * swell);
    color *= mix(1.0, 0.86 + 0.19 * patches + 0.11 * slow + 0.028 * ripple * close, offshore);
    // Broad sky reflection at grazing angles. Keep the surface at the same
    // height as swimmers, docks and hulls while changing its optical normal.
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float detail = 1.0 - smoothstep(0.075, 0.36, reach);
    vec3 normal = normalize(vec3(0.055 * swell * detail, 1.0, 0.056 * ripple * detail + 0.13 * (fine - 0.5) * close));
    float fresnel = pow(1.0 - clamp(dot(viewDir, normal), 0.0, 1.0), 4.0);
    vec3 reflection = reflect(-viewDir, normal);
    float sun = max(dot(reflection, uSunDir), 0.0);
    color = mix(color, uHorizon, 0.24 * fresnel * offshore);
    color += uFoam * offshore * (0.09 * pow(sun, 14.0) + (0.11 + 0.39 * detail) * pow(sun, 148.0));
    // Clear shallows: near the shore the water thins, so the sea floor and its life (SeaLife) show
    // through; a few metres down it closes up into the open sea's solid blue
    float body = mix(0.42, 1.0, smoothstep(0.65, 4.1, d));
    // A single soft band fixed to the beach. Fade it out when the whole
    // band fits inside a pixel, particularly when looking along the shore.
    float foam = 0.0;
    float resolution = 1.0 - smoothstep(0.045, 0.18, fwidth(d));
    if (d < 0.23) {
      float froth = valueNoise(p * 1.35) * 0.7 + valueNoise(p * 3.8) * 0.3;
      float rim = 0.075 + (froth - 0.5) * 0.05;
      float lace = 1.0 - smoothstep(0.0, 0.054, abs(d - rim));
      float wash = 1.0 - smoothstep(0.08, 0.22, d);
      foam = (0.38 * wash + (0.16 + 0.22 * froth) * lace) * resolution;
    }
    // Wave crests rolling in, in torn streaks rather than even rings
    float crest = cos(d * 3.2 - uTime * 0.64 + 0.4 * sin(p.y * 0.15) + slow * 1.4);
    float wave = smoothstep(0.6, 1.0, crest) * offshore * (1.0 - smoothstep(0.75, 2.2, d));
    wave *= smoothstep(0.35, 0.75, slow * 0.6 + fine * 0.6);
    // Open water: long glints of light, faded out with distance so they never shimmer
    float glint = smoothstep(0.8, 0.9, valueNoise(vec2(p.x * 0.6, p.y * 2.2) + uTime * vec2(0.15, 0.35)));
    glint *= smoothstep(1.5, 4.0, d) * (1.0 - smoothstep(0.15, 0.6, fwidth(p.y))) * 0.4;
    float streak = smoothstep(0.91, 1.0, ripple) * smoothstep(0.63, 0.84, fine) * close * offshore;
    float white = clamp(foam + wave * 0.37 + glint + streak * 0.36, 0.0, 1.0);
    color = mix(color, uFoam, white);
    // Blue plankton trace the broken surf after sunset.
    float plankton = smoothstep(0.49, 0.78, fine) * (0.35 + 0.65 * slow);
    color += vec3(0.0, 0.63, 0.79) * uNight * plankton * (wave + 0.65 * streak);
    gl_FragColor = vec4(color, cover * max(body, white));
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

function LandAndSea() {
  const main = useLand(MAIN_TILE)
  const cove = useLand(COVE_TILE)
  const motion = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), [])
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: {
          ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
          ...SEA_UNIFORMS,
          uNight: SKY_UNIFORMS.uNight,
          uHorizon: SKY_UNIFORMS.uHorizon,
          uSunDir: SKY_UNIFORMS.uSunDir,
          uDepth: { value: main.depth },
          uTile: { value: MAIN_TILE.size },
          uCoveDepth: { value: cove.depth },
          uCove: { value: new THREE.Vector3(COVE_TILE.x, COVE_TILE.z, COVE_TILE.size) },
        },
        vertexShader: WATER_VERTEX,
        fragmentShader: WATER_FRAGMENT,
        fog: true,
        // See-through in the shallows (it still writes depth, so nothing under it draws over it)
        transparent: true,
      }),
    [main, cove],
  )
  useLayoutEffect(() => () => material.dispose(), [material])
  useFrame((_, delta) => {
    if (!motion.matches) tickClock(SEA_UNIFORMS.uTime, delta)
  })
  return (
    <>
      <mesh geometry={main.geometry} material={landMaterial()} receiveShadow />
      <mesh geometry={cove.geometry} material={landMaterial()} receiveShadow />
      {/* Draw water before beams, glows and writing that blend onto it. */}
      <mesh rotation-x={-Math.PI / 2} position-y={SEA_SURFACE} material={material} renderOrder={-1}>
        <planeGeometry args={[2400, 2400, 1, 1]} />
      </mesh>
    </>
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
      const outward = palm.outward ?? Math.atan2(palm.x, palm.z)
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
      <Instances geometry={geometry.frond} color="#ffffff" matrices={parts.fronds} receive={false} line={false} snow />
      <Instances geometry={geometry.nut} color="#8a5a33" matrices={parts.nuts} line={false} />
    </>
  )
}

/**
 * A tuft of grass: thin blades fanning out from one root, dark at the root and sunlit at the tips.
 * Each blade has both faces, and every normal points straight up, so a tuft is lit as the ground
 * under it is and never goes dark on its side away from the sun.
 */
const makeTuft = () => {
  const positions = []
  const colors = []
  const root = new THREE.Color('#3d7a34')
  const tip = new THREE.Color('#b9e27a')
  const BLADES = 9
  for (let i = 0; i < BLADES; i++) {
    const around = (i / BLADES) * Math.PI * 2 + (i % 2) * 0.5
    const lean = 0.2 + ((i * 3) % 4) * 0.1
    const tall = 0.3 + ((i * 5) % 4) * 0.055
    const out = [Math.cos(around), Math.sin(around)]
    const side = [-out[1] * 0.045, out[0] * 0.045]
    const left = [out[0] * 0.05 - side[0], 0, out[1] * 0.05 - side[1]]
    const right = [out[0] * 0.05 + side[0], 0, out[1] * 0.05 + side[1]]
    const top = [out[0] * (0.05 + Math.sin(lean) * tall), Math.cos(lean) * tall, out[1] * (0.05 + Math.sin(lean) * tall)]
    positions.push(...left, ...right, ...top, ...right, ...left, ...top)
    for (const shade of [root, root, tip, root, root, tip]) colors.push(shade.r, shade.g, shade.b)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3))
  return geometry
}

// The grass leans with the breeze: its tips more than its roots, every tuft the same way across the
// world, each a beat apart from its neighbours (the push is turned back out of the tuft's own turn and size)
const GRASS_SWAY = /* glsl */ `
  #include <begin_vertex>
  {
    vec2 root = vec2(0.0);
    #ifdef USE_INSTANCING
      root = instanceMatrix[3].xz;
    #endif
    float gust = sin(uTime * 1.6 + root.x * 0.55 + root.y * 0.4) + 0.5 * sin(uTime * 2.7 + root.x * 1.3 - root.y * 0.9);
    vec3 push = vec3(0.8, 0.0, 0.5) * gust * 0.3 * transformed.y * transformed.y;
    #ifdef USE_INSTANCING
      mat3 turn = mat3(instanceMatrix);
      transformed += transpose(turn) * push / dot(turn[0], turn[0]);
    #else
      transformed += push;
    #endif
  }
`

let grass = null
/** The grass tufts' toon material, swaying on island time (the sea's clock). */
const grassMaterial = () => {
  if (!grass) {
    grass = new THREE.MeshToonMaterial({ color: '#ffffff', vertexColors: true, gradientMap: gradientMap() })
    grass.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = SEA_UNIFORMS.uTime
      shader.vertexShader = shader.vertexShader.replace('void main() {', 'uniform float uTime;\nvoid main() {').replace('#include <begin_vertex>', GRASS_SWAY)
    }
    grass.customProgramCacheKey = () => 'hup-grass-sway'
  }
  return grass
}

// Dune grass on the sandbanks: taller, and bleached toward straw by the sun
const DUNE_GRASS = new THREE.Color('#ead9a0')
const PLAIN_GRASS = new THREE.Color('#ffffff')

/** Tufts of grass (terrain's islandProps().tufts), instanced, with no ink outline: blades this thin would be all outline. */
export function GrassTufts({ tufts }) {
  const mesh = useRef(null)
  const geometry = useMemo(() => makeTuft(), [])
  useEffect(() => () => geometry.dispose(), [geometry])
  useLayoutEffect(() => {
    const target = mesh.current
    if (!target) return
    tufts.forEach((tuft, i) => {
      // Rooted a little into the ground, so a tuft on a slope never shows a gap under it
      target.setMatrixAt(i, compose(tuft.x, tuft.y - 0.03, tuft.z, { turn: tuft.turn, scale: tuft.size, sy: tuft.size * (tuft.dune ? 1.5 : 1) }))
      target.setColorAt(i, tuft.dune ? DUNE_GRASS : PLAIN_GRASS)
    })
    target.instanceMatrix.needsUpdate = true
    if (target.instanceColor) target.instanceColor.needsUpdate = true
    target.computeBoundingSphere()
  }, [tufts])
  if (!tufts.length) return null
  return <instancedMesh ref={mesh} args={[geometry, grassMaterial(), tufts.length]} receiveShadow />
}

/** Round, dappled crowns with darker leaves under the branches. */
function Trees({ trees }) {
  const geometry = useMemo(() => ({
    trunk: new THREE.CylinderGeometry(0.21, 0.38, 2.45, 8),
    crown: outcrop('#0c6039', '#99e344', 3, 0.06),
    bough: outcrop('#11462d', '#76b634', 2, 0.07),
  }), [])
  const parts = useMemo(() => {
    const trunk = []
    const light = []
    const dark = []
    trees.forEach((t) => {
      trunk.push(compose(t.x, t.y + 0.91 * t.size, t.z, { scale: t.size }))
      for (let i = 0; i < 3; i++) {
        const turn = t.turn + i * Math.PI * 2 / 3
        const reach = (0.63 + 0.12 * Math.cos(turn)) * t.size
        const dx = Math.sin(turn) * reach
        const dz = Math.cos(turn) * reach
        const branchHeight = (1.86 + i * 0.18) * t.size
        trunk.push(compose(t.x + dx * 0.45, t.y + branchHeight, t.z + dz * 0.45, {
          turn, tiltX: 0.64, sx: t.size * 0.52, sy: t.size * 0.77, sz: t.size * 0.52,
        }))
        dark.push(compose(t.x + dx, t.y + branchHeight + 0.8 * t.size, t.z + dz, {
          turn, sx: 1.22 * t.size, sy: 1.03 * t.size, sz: 1.22 * t.size,
        }))
      }
      light.push(compose(t.x, t.y + 3.47 * t.size, t.z, { turn: t.turn, sx: 1.92 * t.size, sy: 1.76 * t.size, sz: 1.88 * t.size }))
    })
    return { trunk, light, dark }
  }, [trees])
  return (
    <>
      <Instances geometry={geometry.trunk} color={PALETTE.trunk} matrices={parts.trunk} />
      <Instances geometry={geometry.crown} color="#ffffff" matrices={parts.light} receive={false} line={false} snow />
      <Instances geometry={geometry.bough} color="#ffffff" matrices={parts.dark} receive={false} line={false} snow />
    </>
  )
}

function Meadow({ cover }) {
  const bush = useMemo(() => outcrop('#14452c', '#9dcd35', 1, 0.19), [])
  const bloom = useMemo(() => daisy(), [])
  const plants = useMemo(() => ({
    bushes: cover.shrubs.map(({ x, y, z, size, turn }) => compose(x, y + size * 0.25, z, { turn, scale: size, sy: size * 0.72 })),
    blooms: cover.flowers.map(({ x, y, z, size, turn }) => compose(x, y, z, { turn, scale: size, tiltX: Math.sin(turn) * 0.35 })),
  }), [cover])
  return (
    <>
      <Instances geometry={bush} color="#ffffff" matrices={plants.bushes} line={false} snow />
      <Instances geometry={bloom} color="#ffffff" matrices={plants.blooms} line={false} cast={false} snow />
    </>
  )
}

const UMBRELLA_COLORS = ['#ff5962', '#ffab2e', '#38bded', '#a17df9', '#31c18a']

/** Whether a sunbather's towel lies clear of where the club island's bridge comes ashore (the one that didn't is left out). */
const clearOfClubBridge = ({ x, z }) => {
  const { start, end, width } = CLUB_BRIDGE
  const dx = end.x - start.x
  const dz = end.z - start.z
  const t = Math.max(0, Math.min(1, ((x - start.x) * dx + (z - start.z) * dz) / (dx * dx + dz * dz)))
  return Math.hypot(x - start.x - dx * t, z - start.z - dz * t) > width / 2 + 1.4
}

// Two open spots on opposite ends of the south beach have room for friends.
// Keep the original centres so the reserved sand and dig rounds stay the same.
function Sunbathers({ spot }) {
  const { x, y, z, angle, turn, seed } = spot
  const yaw = Math.atan2(-Math.cos(angle), -Math.sin(angle)) + (turn - Math.PI) * 0.08
  if (seed !== 1 && seed !== 7) {
    return (
      <group position={[x, y - 0.02, z]} rotation-y={yaw}>
        <GlobeProp type={spot.boy ? 'sunbatherBoy' : 'sunbather'} variant={spot.variant} umbrella={spot.umbrella} seed={seed} />
      </group>
    )
  }
  // Match the fall of the sand across both towels as well as along them.
  const slope = (dx, dz) => Math.atan((heightAt(x + dx, z + dz) - heightAt(x - dx, z - dz)) / 2)
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  return (
    <group position={[x, y - 0.012, z]} rotation={[-slope(sin, cos), yaw, slope(cos, -sin), 'YXZ']}>
      <group position={[-0.06, 0, -0.5]} rotation-y={0.04}>
        <GlobeProp type="sunbatherFront" variant={seed === 1 ? 2 : 0} seed={seed} />
      </group>
      <group position={[0.06, 0, 0.5]} rotation-y={-0.035}>
        <GlobeProp type="sunbatherFront" variant={1} seed={seed + 100} />
      </group>
    </group>
  )
}

/** A striped beach umbrella with a striped towel beside it. */
function Umbrella({ spot, color }) {
  const shapes = useMemo(() => {
    const cloth = new THREE.ConeGeometry(1.8, 0.75, 48, 5, true)
    const points = cloth.attributes.position
    for (let i = 0; i < points.count; i++) {
      const r = Math.hypot(points.getX(i), points.getZ(i)) / 1.8
      const angle = Math.atan2(points.getZ(i), points.getX(i))
      const pleat = (1 - Math.cos(8 * angle)) * 0.5
      points.setY(i, 0.375 - r * r * 0.75 + pleat * r * (0.08 - 0.25 * r ** 8))
    }
    const canopy = striped(cloth, ['#fff8df', color], 8)
    const box = new THREE.BoxGeometry(1.9, 0.05, 0.95, 6, 1, 1)
    const towel = box.toNonIndexed()
    box.dispose()
    const position = towel.attributes.position
    const data = new Float32Array(position.count * 3)
    const paint = new THREE.Color()
    for (let i = 0; i < position.count; i += 3) {
      const x = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3
      paint.set(Math.abs(x) > 0.4 && Math.abs(x) < 0.64 ? '#fff8df' : color)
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
  const geometry = useMemo(() => outcrop('#564454', '#e1c4a0'), [])
  const matrices = useMemo(() => rocks.map((r) => compose(r.x, r.y + 0.15, r.z, { turn: r.turn, sx: r.size * 1.3, sy: r.size * 0.7, sz: r.size })), [rocks])
  return <Instances geometry={geometry} color="#ffffff" matrices={matrices} line={false} snow />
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
    const positions = star.attributes.position
    const shades = new Float32Array(positions.count * 3)
    const paint = new THREE.Color()
    for (let i = 0; i < positions.count; i++) {
      const r = Math.hypot(positions.getX(i), positions.getZ(i))
      positions.setY(i, positions.getY(i) * (1.5 - r * 2))
      paint.set(r > 0.3 ? '#ffb63d' : '#f55032').toArray(shades, i * 3)
    }
    star.computeVertexNormals()
    return star.setAttribute('color', new THREE.BufferAttribute(shades, 3))
  }, [])
  const matrices = useMemo(() => spots.map((s) => compose(s.x, Math.max(s.y, 0.04) + 0.02, s.z, { turn: s.turn, scale: s.size })), [spots])
  return <Instances geometry={geometry} color="#ffffff" matrices={matrices} line={false} />
}

function Balls({ spots }) {
  const geometry = useMemo(() => striped(new THREE.SphereGeometry(0.42, 32, 16), ['#fff8df', '#ff5661', '#fff8df', '#ffbc20', '#fff8df', '#27beed', '#fff8df', '#2fc194'], 8), [])
  const matrices = useMemo(() => spots.map((s) => compose(s.x, s.y + 0.42, s.z, { turn: s.turn, tiltX: 0.55 })), [spots])
  return <Instances geometry={geometry} color="#ffffff" matrices={matrices} line={false} />
}

function Hut({ hut, red }) {
  const facing = Math.atan2(-hut.x, -hut.z)
  const built = useMemo(() => cottage(red), [red])
  const panes = useRef(null)
  useFrame(() => {
    panes.current.emissiveIntensity = SKY_UNIFORMS.uNight.value
  })
  useEffect(() => () => {
    disposeModel(built)
    built.windows.dispose()
  }, [built])
  return (
    <group position={[hut.x, hut.y, hut.z]} rotation-y={facing}>
      <Solid geometry={built.body} color="#ffffff" line={false} snow />
      <mesh geometry={built.hull} material={outline('#a56439')} />
      <mesh geometry={built.windows}>
        <meshToonMaterial ref={panes} color="#41616c" emissive="#ffb747" gradientMap={gradientMap()} />
      </mesh>
    </group>
  )
}

const BOARDS = ['#d59251', '#e4ac68', '#db9754', '#ce854a', '#e0a15b']

/** Pier and cove dock, including their piles, brass post caps and rope collars, in one mesh. */
function Deck({ deck }) {
  const dx = deck.end.x - deck.start.x
  const dz = deck.end.z - deck.start.z
  const length = Math.hypot(dx, dz)
  const angle = Math.atan2(dx, dz)
  const geometry = useMemo(() => {
    const parts = []
    const count = Math.ceil(length / PLANK)
    const gap = length / count
    for (let i = 0; i < count; i++) {
      const z = -length / 2 + (i + 0.5) * gap
      parts.push(tint(new THREE.BoxGeometry(deck.width, 0.24, gap - 0.023).translate(0, deck.deck - 0.12, z), BOARDS[i % BOARDS.length]))
    }
    const posts = Math.max(2, Math.round(length / 4))
    for (const side of [-1, 1]) {
      const x = side * (deck.width / 2 - 0.1)
      for (let i = 0; i <= posts; i++) {
        const z = -length / 2 + (i / posts) * length
        const base = deck.deck + 1
        parts.push(
          tint(new THREE.CylinderGeometry(0.13, 0.16, base + 2.5, 8).translate(x, (base - 2.5) / 2, z), PALETTE.woodDark),
          tint(new THREE.CylinderGeometry(0.15, 0.15, 0.07, 8).translate(x, base, z), '#efb15b'),
          tint(new THREE.CylinderGeometry(0.145, 0.145, 0.12, 8).translate(x, base - 0.22, z), '#e4bb83'),
        )
      }
      parts.push(tint(new THREE.BoxGeometry(0.12, 0.12, length).translate(x, deck.deck + 0.9, 0), '#ad6534'))
    }
    return mergeGeometries(parts)
  }, [deck, length])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <group position={[(deck.start.x + deck.end.x) / 2, 0, (deck.start.z + deck.end.z) / 2]} rotation-y={angle}>
      <Solid geometry={geometry} color="#ffffff" line={false} />
    </group>
  )
}

// An arched bridge: planks this long along it (with a gap between), posts this far apart, the top and
// middle rails this high over the planks, and the end posts down into the shore this deep
const PLANK = 0.5
const BALUSTER_GAP = 1.4
const RAIL = [1, 0.5]
const FOOTING = 2.5

// Keep the lantern glass and its glow on the same rail post, even where
// the circular bridge landings interrupt the rails.
const bridgePosts = new Map()
for (const deck of [...BRIDGES, CLUB_BRIDGE]) {
  const { start, end } = deck
  const dx = end.x - start.x
  const dz = end.z - start.z
  const length = Math.hypot(dx, dz)
  const crossings = CROSSINGS.filter(p => p.decks.includes(deck))
  const count = Math.max(2, Math.round(length / BALUSTER_GAP))
  const posts = []
  for (let i = 0; i <= count; i++) {
    const t = i / count
    for (const side of [-1, 1]) {
      const x = side * (deck.width / 2 - 0.1)
      const z = (t - 0.5) * length
      const worldX = start.x + t * dx + x * dz / length
      const worldZ = start.z + t * dz - x * dx / length
      if (crossings.some(p => Math.hypot(worldX - p.x, worldZ - p.z) < p.r + 0.35)) continue
      const lamp = i % 3 === 1 && i < count - 1
      const shade = lamp ? ['#e45335', '#168f98', '#ec9c2c'][(Math.floor(i / 3) + (side < 0 ? 1 : 0)) % 3] : null
      posts.push({ x, z, end: i === 0 || i === count, shade, worldX, worldZ, y: deckHeight(deck, t) + RAIL[0] })
    }
  }
  bridgePosts.set(deck, posts)
}

export const bridgeLanterns = Array.from(bridgePosts.values()).flat().filter(p => p.shade)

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
    // The landings this bridge runs into where it crosses another (CROSSINGS), in its own frame: its
    // planks, beams and rails stop under and at their round floors, which carry the way on
    const mid = { x: (deck.start.x + deck.end.x) / 2, z: (deck.start.z + deck.end.z) / 2 }
    const landings = CROSSINGS.filter((crossing) => crossing.decks.includes(deck)).map((crossing) => ({
      x: (crossing.x - mid.x) * Math.cos(angle) - (crossing.z - mid.z) * Math.sin(angle),
      z: (crossing.x - mid.x) * Math.sin(angle) + (crossing.z - mid.z) * Math.cos(angle),
      r: crossing.r,
    }))
    const covered = (x, z, inset = 0) => landings.some((landing) => Math.hypot(x - landing.x, z - landing.z) < landing.r - inset)
    // The stretches of the line along the bridge at `x`, from z0 to z1, outside every landing (shrunk by `inset`)
    const outside = (x, z0, z1, inset) => {
      let pieces = [[z0, z1]]
      for (const landing of landings) {
        const reach = (landing.r - inset) ** 2 - (x - landing.x) ** 2
        if (reach <= 0) continue
        const from = landing.z - Math.sqrt(reach)
        const to = landing.z + Math.sqrt(reach)
        pieces = pieces.flatMap(([a, b]) => [[a, Math.min(b, from)], [Math.max(a, to), b]]).filter(([a, b]) => b - a > 0.01)
      }
      return pieces
    }
    // Planks across, each tilted to the arch where it lies (those wholly under a landing's floor left out)
    const planks = []
    const count = Math.max(2, Math.round(length / PLANK))
    for (let i = 0; i < count; i++) {
      const z = -length / 2 + ((i + 0.5) / count) * length
      const step = length / count
      if ([-1, 1].every((across) => [-1, 1].every((along) => covered((across * deck.width) / 2, z + (along * step) / 2, 0.02)))) continue
      const slope = Math.atan2(at(z + step / 2) - at(z - step / 2), step)
      const board = new THREE.BoxGeometry(deck.width, 0.1, step - 0.035).rotateX(-slope).translate(0, at(z) - 0.05, z)
      planks.push(tint(board, BOARDS[i % BOARDS.length]))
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
        for (const [a, b] of outside(x, z0, z1, 0.05)) timber.push(beam(point(a, -0.08), point(b, -0.08), 0.2, 0.32))
        // The rails end at the landing's own rail posts, just in from its edge
        for (const [a, b] of outside(x, z0, z1, LANDING_RAIL_INSET)) {
          timber.push(beam(point(a, RAIL[0]), point(b, RAIL[0]), 0.14, 0.12))
          timber.push(beam(point(a, RAIL[1]), point(b, RAIL[1]), 0.08, 0.08))
        }
      }
    }
    // Posts along both sides, the end ones thicker, taller and footed in the shore
    for (const { x, z, end, y, shade } of bridgePosts.get(deck)) {
      if (end) {
        timber.push(post(x, z, -FOOTING, y + 0.25, 0.26))
        planks.push(tint(post(x, z, y + 0.25, y + 0.33, 0.34), '#f9ba57'))
        planks.push(tint(post(x, z, at(z) + 0.65, at(z) + 0.8, 0.29), '#d9ac72'))
      } else {
        timber.push(post(x, z, at(z) - 0.3, y + 0.08, 0.13))
        if (!shade) continue
        planks.push(tint(post(x, z, y + 0.06, y + 0.16, 0.21), shade))
        planks.push(tint(post(x, z, y + 0.16, y + 0.43, 0.17), '#ffe381'))
        planks.push(tint(new THREE.ConeGeometry(0.21, 0.17, 4).rotateY(Math.PI / 4).translate(x, y + 0.515, z), shade))
      }
    }
    const merged = { planks: mergeGeometries(planks), timber: mergeGeometries(timber) }
    ;[...planks, ...timber].forEach((part) => part.dispose())
    return merged
  }, [deck, length, angle])
  useEffect(() => () => Object.values(geometry).forEach((g) => g.dispose()), [geometry])
  return (
    <group position={[(deck.start.x + deck.end.x) / 2, 0, (deck.start.z + deck.end.z) / 2]} rotation-y={angle}>
      <Solid geometry={geometry.planks} color="#ffffff" line={false} />
      <Solid geometry={geometry.timber} color={PALETTE.woodDark} />
    </group>
  )
}

/** How far in from a crossing landing's edge its rail runs (and the bridges' rails end, at its posts). */
const LANDING_RAIL_INSET = 0.1

/**
 * The round landing where two bridges cross (terrain's CROSSINGS): a plank floor on legs down into
 * the sea, and a rail round it between the four ways on, with a stout post either side of each, where
 * the bridges' own rails end. Two merged meshes, as a bridge is.
 */
function CrossingLanding({ crossing }) {
  const geometry = useMemo(() => {
    const { y, r } = crossing
    const floor = new THREE.CylinderGeometry(r, r, 0.24, 36).translate(0, y - 0.12, 0)
    const timber = []
    for (let k = 0; k < 6; k++) {
      const around = (k / 6) * Math.PI * 2 + 0.3
      timber.push(post(Math.cos(around) * (r - 0.45), Math.sin(around) * (r - 0.45), -FOOTING, y - 0.2, 0.24))
    }
    // The four ways on, as bearings round the floor (atan2(z, x)), each as wide as its bridge's rails are apart
    const ring = r - LANDING_RAIL_INSET
    const ways = crossing.decks
      .flatMap((deck) => {
        const along = Math.atan2(deck.end.z - deck.start.z, deck.end.x - deck.start.x)
        return [along, along + Math.PI].map((bearing) => ({ bearing: THREE.MathUtils.euclideanModulo(bearing, Math.PI * 2), half: Math.asin(Math.min(1, (deck.width / 2 - 0.1) / ring)) }))
      })
      .sort((a, b) => a.bearing - b.bearing)
    const on = (bearing) => [Math.cos(bearing) * ring, Math.sin(bearing) * ring]
    const rail = (bearing, lift) => new THREE.Vector3(Math.cos(bearing) * ring, y + lift, Math.sin(bearing) * ring)
    ways.forEach((way, k) => {
      const next = ways[(k + 1) % ways.length]
      const from = way.bearing + way.half
      const to = next.bearing - next.half + (k === ways.length - 1 ? Math.PI * 2 : 0)
      for (const bearing of [from, to]) {
        const [x, z] = on(bearing)
        timber.push(post(x, z, y - 0.3, y + RAIL[0] + 0.25, 0.26))
        timber.push(post(x, z, y + RAIL[0] + 0.25, y + RAIL[0] + 0.33, 0.34))
      }
      const span = to - from
      if (span <= 0.02) return
      const runs = Math.max(1, Math.ceil((span * ring) / 0.5))
      for (let i = 0; i < runs; i++) {
        const a = from + (span * i) / runs
        const b = from + (span * (i + 1)) / runs
        timber.push(beam(rail(a, RAIL[0]), rail(b, RAIL[0]), 0.14, 0.12))
        timber.push(beam(rail(a, RAIL[1]), rail(b, RAIL[1]), 0.08, 0.08))
      }
      const between = Math.floor((span * ring) / BALUSTER_GAP)
      for (let i = 1; i <= between; i++) {
        const [x, z] = on(from + (span * i) / (between + 1))
        timber.push(post(x, z, y - 0.3, y + RAIL[0] + 0.08, 0.13))
      }
    })
    const merged = mergeGeometries(timber)
    timber.forEach((part) => part.dispose())
    return { floor, timber: merged }
  }, [crossing])
  useEffect(() => () => Object.values(geometry).forEach((g) => g.dispose()), [geometry])
  return (
    <group position={[crossing.x, 0, crossing.z]}>
      <Solid geometry={geometry.floor} color={PALETTE.wood} />
      <Solid geometry={geometry.timber} color={PALETTE.woodDark} />
    </group>
  )
}

function Lighthouse({ at }) {
  const trim = useMemo(() => lighthouseTrim(), [])
  useEffect(() => () => disposeModel(trim), [trim])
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
      <Solid geometry={trim.body} color="#ffffff" line={false} />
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

export default function Scenery({ spots, chest, jackpot }) {
  const props = useMemo(() => islandProps(), [])
  const palms = useMemo(() => [
    ...props.palms,
    ...miniIslands().flatMap(({ id, spots }) => spots.slice(0, 2 + id % 2).map((p, i) => ({
      ...p, outward: p.turn, turn: p.turn + id * 1.64, size: i === 0 ? 1 + p.size * 0.3 : p.size * 0.97,
    }))),
  ], [props])
  const trees = useMemo(() => props.trees.filter(onGreenSlope), [props])
  const meadow = useMemo(() => groundCover(trees), [trees])
  const cover = useMemo(() => clearDigSites(meadow, [...spots, chest, jackpot].filter(Boolean)), [meadow, spots, chest, jackpot])
  const rocks = useMemo(() => [...props.rocks, ...cover.stones], [props, cover])
  // The tufts out past every buildable circle; the ones inside are their island's (Plots)
  const openTufts = useMemo(() => [...props.tufts.filter((tuft) => tuft.plot === null), ...cover.tufts], [props, cover])
  return (
    <>
      <Sky />
      <Gulls />
      <LandAndSea />
      <SeaLife />
      <SandWriting />
      <BeachPriceBoards />
      <AdBoard />
      <Palms palms={palms} />
      <Palms palms={props.covePalms} />
      <Palms palms={props.clubPalms} />
      <Trees trees={trees} />
      <Meadow cover={cover} />
      <BananaGrove />
      <BeachWalkers />
      <YogaClass />
      <HupClub />
      {props.umbrellas.map((spot, i) => <Umbrella key={i} spot={spot} color={UMBRELLA_COLORS[i % UMBRELLA_COLORS.length]} />)}
      <Rocks rocks={rocks} />
      <Rocks rocks={props.shoreRocks} />
      <GrassTufts tufts={openTufts} />
      <MagicMushrooms patches={props.mushrooms} />
      {props.farm && <Farmstead farm={props.farm} />}
      <Waterfall />
      <Volcano />
      <VogelstellerStatue />
      <Starfish spots={props.starfish} />
      <Balls spots={props.balls} />
      {props.huts.map((hut, i) => <Hut key={i} hut={hut} red={i % 2 === 0} />)}
      {[...BRIDGES, CLUB_BRIDGE].map((bridge, i) => (
        <ArchBridge key={i} deck={bridge} />
      ))}
      {CROSSINGS.map((crossing, i) => (
        <CrossingLanding key={i} crossing={crossing} />
      ))}
      <Deck deck={PIER} />
      <Deck deck={COVE_DOCK} />
      <Lighthouse at={props.lighthouse} />
      <Boats />
      <PirateShip />
      <PirateIsland />
      {props.sunbathers.filter(clearOfClubBridge).map((spot) => <Sunbathers key={spot.seed} spot={spot} />)}
    </>
  )
}
