/**
 * @file components/island/toon.js
 * @description Hup Island's soft cel shading and ink outlines. An inverted hull expands in view
 * space, capped in world units so small models stay legible on the map. The outline
 * works on plain and instanced meshes, and fades into the haze with the rest of the scene.
 */

import * as THREE from 'three'
import { SEASON_UNIFORMS } from './season'

// Lettering sits only a few millimetres off the wood. At walking distance
// both layers can quantize to the same depth, especially at an angle.
// Bias just the printed face, keeping occlusion by nearer objects intact.
export const SIGN_DEPTH = {
  polygonOffset: true,
  polygonOffsetFactor: -1,
  polygonOffsetUnits: -4,
}

// --- Cel shading ---

let gradient = null
/** Linear filtering between a few steps: cel shading with soft edges between the bands. */
export const gradientMap = () => {
  if (!gradient) {
    // Keep a cool ambient side and let the last band catch the warm direct light.
    const bands = new Uint8Array([12, 21, 33, 54, 117, 153, 212, 255])
    gradient = new THREE.DataTexture(bands, bands.length, 1, THREE.RedFormat)
    gradient.minFilter = THREE.LinearFilter
    gradient.magFilter = THREE.LinearFilter
    gradient.generateMipmaps = false
    gradient.needsUpdate = true
  }
  return gradient
}

// Snow settling on whatever faces up, as much as SEASON_UNIFORMS.uSnow says: `normal` is the
// view-space normal here, so up is the world's up seen from the camera
const SNOW_CAP = /* glsl */ `
  #include <normal_fragment_maps>
  {
    float up = dot(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.94, 0.96, 1.0), smoothstep(0.3, 0.72, up) * uSnow);
  }
`

/** Lets a toon material whiten under snow on its upward faces (season.js). */
const withSnow = (material) => {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = SEASON_UNIFORMS.uSnow
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform float uSnow;\nvoid main() {').replace('#include <normal_fragment_maps>', SNOW_CAP)
  }
  material.customProgramCacheKey = () => 'hup-toon-snow'
  return material
}

const toonCache = new Map()
/**
 * A shared toon material for a colour (and options). `snow`: its upward faces whiten while a season
 * lays snow (trees, palms, rocks, roofs; never people).
 */
export function toon(color, { side = THREE.FrontSide, vertexColors = false, emissive = null, flat = false, snow = false } = {}) {
  const key = `${color}|${side}|${vertexColors}|${emissive}|${flat}|${snow}`
  if (!toonCache.has(key)) {
    const material = new THREE.MeshToonMaterial({
      color,
      side,
      vertexColors,
      gradientMap: gradientMap(),
      emissive: emissive || '#000000',
      emissiveIntensity: emissive ? 0.7 : 0,
    })
    // MeshToonMaterial doesn't accept flatShading. Faceted props use face normals.
    if (flat) material.defines = { ...material.defines, FLAT_SHADED: '' }
    toonCache.set(key, snow ? withSnow(material) : material)
  }
  return toonCache.get(key)
}

// --- Outlines ---

/** Outline width as a share of view distance (Hup Globes used 0.0018 on a 540px globe). */
const OUTLINE_WIDTH = 0.0016
const OUTLINE_DARKEN = 0.42
const OUTLINE_INK = new THREE.Color('#533d48')

const OUTLINE_VERTEX = /* glsl */ `
  uniform float uWidth;
  #include <fog_pars_vertex>
  void main() {
    vec4 local = vec4(position, 1.0);
    vec3 n = normal;
    #ifdef USE_INSTANCING
      local = instanceMatrix * local;
      n = mat3(instanceMatrix) * n;
    #endif
    vec4 mvPosition = modelViewMatrix * local;
    vec3 viewNormal = normalize(mat3(modelViewMatrix) * n);
    mvPosition.xyz += viewNormal * min(0.055, uWidth * -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`

const OUTLINE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  #include <fog_pars_fragment>
  void main() {
    gl_FragColor = vec4(uColor, 1.0);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`

const outlineCache = new Map()
/** The ink outline for a body colour: the colour darkened and warmed toward the shared ink. */
export function outline(color, width = OUTLINE_WIDTH) {
  const ink = new THREE.Color(color).multiplyScalar(OUTLINE_DARKEN).lerp(OUTLINE_INK, 0.25)
  const key = `${ink.getHexString()}|${width}`
  if (!outlineCache.has(key)) {
    outlineCache.set(
      key,
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: ink }, uWidth: { value: width } }]),
        vertexShader: OUTLINE_VERTEX,
        fragmentShader: OUTLINE_FRAGMENT,
        side: THREE.BackSide,
        fog: true,
      }),
    )
  }
  return outlineCache.get(key)
}

/** The Hup Globes palette for the beach (the globes' Sunny Beach, with grass and wood). */
export const PALETTE = {
  sand: '#f6dfa8',
  shore: '#ecca8c',
  sandDark: '#d9b57a',
  grass: '#a4dd7c',
  meadow: '#7fd06c',
  hill: '#5fb85f',
  foliage: '#92cf49',
  foliageDark: '#3e9144',
  trunk: '#ad6237',
  trunkDark: '#8a492c',
  wood: '#d89759',
  woodDark: '#8b4e31',
  water: '#62d2f2',
  deep: '#2aa3d8',
  foam: '#ffffff',
  rock: '#b9a296',
  accent: '#ff9cc2',
  coral: '#ff7b6b',
  sky: '#a8dcff',
  haze: '#ffe8ee',
}

const LAND = Object.fromEntries(['sand', 'shore', 'grass', 'meadow', 'hill'].map((key) => [key, new THREE.Color(PALETTE[key])]))

/** The ground's colour at a height: shore, sand, then grass greening to meadow and hill. Written into `out`. */
export const landColor = (height, out) => {
  if (height < 0.12) return out.copy(LAND.shore)
  if (height < 0.75) return out.copy(LAND.sand)
  if (height < 1.15) return out.copy(LAND.sand).lerp(LAND.grass, (height - 0.75) / 0.4)
  if (height < 3.2) return out.copy(LAND.grass).lerp(LAND.meadow, (height - 1.15) / 2.05)
  return out.copy(LAND.meadow).lerp(LAND.hill, Math.min(1, (height - 3.2) / 2))
}
