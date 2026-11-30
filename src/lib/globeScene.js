/**
 * @file lib/globeScene.js
 * @description A Hup globe, drawn like a soft illustration: the floor of the glass is a little
 * island of sand that rises toward the back, the sea fills a crescent along the front, and the
 * props, creatures and drifting particles lib/globeSeed rolled stand on the beach, with any decor
 * the owner holds placed among them. The whole globe sits on a fluted stand in front of a pastel
 * wall and table.
 *
 * Solid shapes get a thin outline in a darker shade of their own colour (an inverted hull
 * pushed out in view space, so the line keeps one width at any zoom) and smooth cel shading,
 * which is what makes the 3D read as drawn.
 *
 * Plain three.js with no React, loaded with a dynamic import so three.js only ships to pages
 * that show a globe. The scene decides nothing about the globe — it draws what rollGlobe() and
 * placeDecor() return, and the small details it adds (frond jitter, particle spawn points) come
 * from the globe's own seed, so a given seed always renders the same. Decor is built last, from
 * a stream of its own, so adding a piece never shifts the rolled scene around it.
 *
 * Inside this file `island` is the rolled globe: the landmass is what most of the code draws.
 *
 * Units: the glass has a radius of 1 and its centre sits at the origin.
 */

import * as THREE from 'three'
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { keccak256, stringToBytes } from 'viem'
import { BACKDROPS, GLASS_FINISHES } from '@/lib/globeLooks'
import { createRng, shorelineZ } from '@/lib/globeSeed'

// --- Layout (globe radii) ---
const GLASS_R = 1
const BOWL_R = 0.985
const WATER_Y = -0.56
const RIM_R = Math.sqrt(BOWL_R * BOWL_R - WATER_Y * WATER_Y)
const STAND_TOP = -0.74
const SKY_TOP = 0.8
const PROP_SCALE = 1.7
const CREATURE_SCALE = 1.8
const UP = new THREE.Vector3(0, 1, 0)

// --- Drawn look ---
// Outline width as a share of view distance: about 1.3 CSS pixels on a 540px globe
const OUTLINE_WIDTH = 0.0018
const OUTLINE_DARKEN = 0.58
const OUTLINE_INK = new THREE.Color('#7a5a66')

// --- Motion ---
const AUTO_SPIN = 0.18
const DRAG_SPIN = 0.008
const SPIN_FRICTION = 3.2
const TILT_LIMIT = 0.28
const IDLE_BEFORE_SPIN = 2.4
const SNAPSHOT_TIME = 2.2
const SNAPSHOT_YAW = 0

const LIGHTS = {
  day: { sky: '#ffffff', ground: '#ffd9e4', hemi: 1.7, sun: '#fff6ee', sunI: 1.7, sunPos: [1.6, 3, 2.2], wall: ['#ffe6ee', '#ffc8d8'], table: ['#ffe3eb', '#ffd3df'], glass: '#ffe9f0', rim: '#e7a9bd' },
  golden: { sky: '#fff0e0', ground: '#f6c3b0', hemi: 1.6, sun: '#ffcf96', sunI: 1.8, sunPos: [-2, 1.8, 1.6], wall: ['#ffead6', '#ffc6b2'], table: ['#ffe4d2', '#ffd2bd'], glass: '#fff0e4', rim: '#e3a98f' },
  frost: { sky: '#f2f8ff', ground: '#d6e4ff', hemi: 1.8, sun: '#ffffff', sunI: 1.5, sunPos: [1.4, 3, 2], wall: ['#eef3ff', '#cfdaf8'], table: ['#e6edff', '#d6e0fa'], glass: '#eef4ff', rim: '#a9b9e3' },
  night: { sky: '#a3b3ea', ground: '#3c4070', hemi: 1.15, sun: '#c8d4ff', sunI: 0.9, sunPos: [-1.2, 2.6, 1.4], wall: ['#4b4f8f', '#2b2e66'], table: ['#3a3d78', '#30336a'], glass: '#c9d4ff', rim: '#8a93d6' },
}

const PARTICLES = {
  sparkles: { count: 42, color: '#ffffff', size: 30, twinkle: 1, motion: 'drift' },
  bubbles: { count: 34, color: '#e8fdff', size: 34, twinkle: 0.2, motion: 'rise', ring: true },
  leaves: { count: 26, color: '#f39a52', size: 38, twinkle: 0.15, motion: 'fall' },
  snow: { count: 110, color: '#ffffff', size: 26, twinkle: 0.1, motion: 'fall' },
  dust: { count: 40, color: '#ffe7b8', size: 22, twinkle: 0.6, motion: 'drift' },
  petals: { count: 40, color: '#ffb3d6', size: 34, twinkle: 0.2, motion: 'fall' },
  fireflies: { count: 32, color: '#fff3a0', size: 34, twinkle: 1, motion: 'wander', glow: true },
  glitter: { count: 60, color: '#fff2b0', size: 26, twinkle: 1, motion: 'drift' },
}

// --- Shared building blocks ---

const makeGradientMap = () => {
  // Linear filtering between a few steps: cel shading with soft edges between the bands
  const texture = new THREE.DataTexture(new Uint8Array([150, 200, 240, 255]), 4, 1, THREE.RedFormat)
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = false
  texture.needsUpdate = true
  return texture
}

const canvasTexture = (draw, width = 128, height = width) => {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d'), width, height)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 4
  return texture
}

const stripeTexture = (colors, count, horizontal = false) =>
  canvasTexture((g, size) => {
    const w = size / count
    for (let i = 0; i < count; i++) {
      g.fillStyle = colors[i % colors.length]
      if (horizontal) g.fillRect(0, i * w, size, w + 1)
      else g.fillRect(i * w, 0, w + 1, size)
    }
  })

const swirlTexture = (a, b) =>
  canvasTexture((g, size) => {
    g.fillStyle = a
    g.fillRect(0, 0, size, size)
    g.strokeStyle = b
    g.lineWidth = size * 0.08
    g.beginPath()
    for (let t = 0; t < 1; t += 0.005) {
      const angle = t * Math.PI * 7
      const r = t * size * 0.5
      const x = size / 2 + Math.cos(angle) * r
      const y = size / 2 + Math.sin(angle) * r
      if (t === 0) g.moveTo(x, y)
      else g.lineTo(x, y)
    }
    g.stroke()
  })

const radialTexture = (rgb, alpha) =>
  canvasTexture((g, size) => {
    const gradient = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    gradient.addColorStop(0, `rgba(${rgb}, ${alpha})`)
    gradient.addColorStop(1, `rgba(${rgb}, 0)`)
    g.fillStyle = gradient
    g.fillRect(0, 0, size, size)
  })

// The room behind the globe: a wall with soft light spots, and the table it stands on
const roomTexture = (preset, rng) =>
  canvasTexture((g, w, h) => {
    const horizon = Math.round(h * 0.7)
    const wall = g.createLinearGradient(0, 0, 0, horizon)
    wall.addColorStop(0, preset.wall[0])
    wall.addColorStop(1, preset.wall[1])
    g.fillStyle = wall
    g.fillRect(0, 0, w, horizon)
    const table = g.createLinearGradient(0, horizon, 0, h)
    table.addColorStop(0, preset.table[0])
    table.addColorStop(1, preset.table[1])
    g.fillStyle = table
    g.fillRect(0, horizon, w, h - horizon)
    g.fillStyle = 'rgba(255, 255, 255, 0.55)'
    g.fillRect(0, horizon, w, 2)
    for (let i = 0; i < 7; i++) {
      const x = rng.range(0, w)
      const y = rng.range(h * 0.05, horizon * 0.95)
      const r = rng.range(4, 10)
      const spot = g.createRadialGradient(x, y, 0, x, y, r)
      spot.addColorStop(0, 'rgba(255, 255, 255, 0.7)')
      spot.addColorStop(1, 'rgba(255, 255, 255, 0)')
      g.fillStyle = spot
      g.beginPath()
      g.arc(x, y, r, 0, Math.PI * 2)
      g.fill()
    }
  }, 256, 256)

function disposeObject(root) {
  const seen = new Set()
  const disposeTexture = (texture) => {
    if (texture?.isTexture && !seen.has(texture)) {
      seen.add(texture)
      texture.dispose()
    }
  }
  root.traverse((obj) => {
    if (obj.geometry && !seen.has(obj.geometry)) {
      seen.add(obj.geometry)
      obj.geometry.dispose()
    }
    const materials = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
    for (const material of materials) {
      if (seen.has(material)) continue
      seen.add(material)
      disposeTexture(material.map)
      disposeTexture(material.gradientMap)
      if (material.uniforms) Object.values(material.uniforms).forEach((u) => disposeTexture(u.value))
      material.dispose()
    }
  })
}

// The LUKSO mark (the same path as config/chainIcons), extruded for the LUKSO Logo decor.
// Parsed once per page; every globe that shows the logo shares the shapes.
const LUKSO_MARK_PATH = 'M27.6553 6.05588L18.3339 0.712379C16.6833 -0.23746 14.6428 -0.23746 12.9922 0.712379L3.67087 6.05588C2.02027 7.00572 1 8.75682 1 10.6512V21.3435C1 23.2379 2.02027 24.989 3.67087 25.9388L12.9922 31.2876C14.6428 32.2375 16.6833 32.2375 18.3339 31.2876L27.6553 25.9388C29.3059 24.989 30.3261 23.2379 30.3261 21.3435V10.6512C30.3261 8.75682 29.3112 7.00572 27.6553 6.05588ZM23.0614 17.0613L20.289 21.8317C19.9097 22.4897 19.2046 22.893 18.4408 22.893H12.8907C12.1268 22.893 11.4217 22.4897 11.0425 21.8317L8.26476 17.0613C7.8855 16.4033 7.8855 15.5967 8.26476 14.9387L11.0371 10.1683C11.4164 9.51032 12.1215 9.10704 12.8854 9.10704H18.4301C19.1939 9.10704 19.8991 9.51032 20.2783 10.1683L23.0507 14.9387C23.4406 15.5967 23.4406 16.4033 23.0614 17.0613Z'
let luksoShapes = null
const luksoMarkShapes = () => {
  if (!luksoShapes) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="${LUKSO_MARK_PATH}"/></svg>`
    luksoShapes = new SVGLoader().parse(svg).paths.flatMap((path) => SVGLoader.createShapes(path))
  }
  return luksoShapes
}

// The UP! mark (components/achievements/UniversalProfileIcon), extruded for the UP Logo decor;
// the lettering is cut out of the tile (evenodd), so it shows as holes.
const UP_MARK_PATH = 'M12 2h40a10 10 0 0 1 10 10v40a10 10 0 0 1-10 10H12A10 10 0 0 1 2 52V12A10 10 0 0 1 12 2ZM8 21v15c0 7 4 11 11 11s11-4 11-11V21h-7v15c0 3-1 5-4 5s-4-2-4-5V21H8Zm26 0v26h6v-8h3c6 0 9-3 9-9s-3-9-9-9h-9Zm6 6h3c2 0 3 1 3 3s-1 3-3 3h-3v-6Zm14-6 1 17h3l1-17h-5Zm2.5 20a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'
let upShapes = null
const upMarkShapes = () => {
  if (!upShapes) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill-rule="evenodd" d="${UP_MARK_PATH}"/></svg>`
    upShapes = new SVGLoader().parse(svg).paths.flatMap((path) => SVGLoader.createShapes(path))
  }
  return upShapes
}

// --- Shaders ---

const GLASS_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`

const GLASS_FRAGMENT = /* glsl */ `
  uniform vec3 uTint;
  uniform vec3 uRim;
  uniform float uStrength;
  uniform float uFill;
  uniform float uFrost;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec3 n = normalize(vNormal);
    if (!gl_FrontFacing) n = -n;
    float facing = max(dot(n, normalize(vView)), 0.0);
    float fresnel = pow(1.0 - facing, 2.6);
    vec3 key = normalize(vec3(-0.55, 0.62, 0.6));
    // A soft glint and a broad sheen around it, drawn rather than physical
    float h = dot(n, normalize(key + vView));
    float spec = smoothstep(0.994, 0.9995, h) * 0.8 + smoothstep(0.95, 0.985, h) * (1.0 - smoothstep(0.985, 0.995, h)) * 0.12;
    // A soft outline where the glass turns away, and a faint ring of light near the top
    float outline = 1.0 - smoothstep(0.04, 0.16, facing);
    float ring = 1.0 - smoothstep(0.0, 0.04, abs(n.y - 0.9));
    float alpha = (0.05 + uFill + fresnel * 0.3 + spec + ring * 0.18) * uStrength;
    vec3 color = mix(uTint, vec3(1.0), clamp(fresnel + spec + ring, 0.0, 1.0) * (1.0 - uFill * 2.5));
    // Frost: iced toward the edges, a clear window where the glass faces the viewer, and a fine
    // grain so it reads as ice rather than fog
    float grain = fract(sin(dot(n.xy * 91.7 + n.z * 37.3, vec2(12.9898, 78.233))) * 43758.5453);
    float ice = uFrost * (smoothstep(0.2, 0.8, 1.0 - facing) * 0.8 + 0.08) * (0.8 + grain * 0.4);
    color = mix(color, vec3(1.0), ice * 0.85);
    alpha = mix(alpha, 0.88 * uStrength + 0.1, ice);
    color = mix(color, uRim, outline);
    alpha = max(alpha, outline * 0.7 * uStrength);
    gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.92));
    #include <colorspace_fragment>
  }
`

const LOCAL_VERTEX = /* glsl */ `
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

// The same shoreline as lib/globeSeed's shorelineZ, so foam lands exactly on the sand's edge
const SHORE_GLSL = /* glsl */ `
  uniform float uShoreZ;
  uniform float uShoreTilt;
  uniform vec2 uWaveK;
  uniform vec2 uWaveAmp;
  uniform vec2 uWavePhase;
  uniform float uRise;
  uniform float uWaterY;
  float shoreZ(float x) {
    return uShoreZ + uShoreTilt * x + uWaveAmp.x * sin(uWaveK.x * x + uWavePhase.x) + uWaveAmp.y * sin(uWaveK.y * x + uWavePhase.y);
  }
`

const SURFACE_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uShallow;
  uniform vec3 uDeep;
  uniform vec3 uFoam;
  uniform float uRimR;
  varying vec3 vLocal;
  ${SHORE_GLSL}
  void main() {
    float d = vLocal.z - shoreZ(vLocal.x);
    vec3 color = mix(uShallow, uDeep, smoothstep(0.02, 0.4, d));
    float aa = fwidth(d) * 1.2;
    float lap = 0.025 + 0.012 * sin(uTime * 1.6 + vLocal.x * 9.0);
    float foam = 1.0 - smoothstep(lap - aa, lap + aa, d);
    float band = fract(d * 7.0 - uTime * 0.3);
    float bandAa = fwidth(d * 7.0) * 1.2;
    float wave = smoothstep(0.9 - bandAa, 0.9 + bandAa, band) * (1.0 - smoothstep(0.97, 0.97 + bandAa, band));
    wave *= smoothstep(0.03, 0.06, d) * (1.0 - smoothstep(0.2, 0.45, d));
    float edge = smoothstep(uRimR - 0.035, uRimR - 0.02, length(vLocal.xz));
    color = mix(color, uFoam, clamp(foam + wave * 0.7 + edge * 0.6, 0.0, 1.0));
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`

// The bottom of the glass seen from the side: sand in layers behind the shore, sea in front
const BOWL_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uShallow;
  uniform vec3 uDeep;
  uniform vec3 uFoam;
  uniform vec3 uSand;
  uniform vec3 uSandDark;
  varying vec3 vLocal;
  ${SHORE_GLSL}
  void main() {
    float inland = shoreZ(vLocal.x) - vLocal.z;
    float top = inland > 0.0 ? uWaterY + 0.012 + uRise * smoothstep(0.0, 0.45, inland) : uWaterY;
    if (vLocal.y > top) discard;
    vec3 color;
    if (inland > 0.0) {
      float layer = smoothstep(0.4, 0.6, fract((top - vLocal.y) * 14.0 + sin(atan(vLocal.z, vLocal.x) * 6.0) * 0.3));
      color = mix(uSand, uSandDark, layer * 0.5 + smoothstep(0.0, 0.3, top - vLocal.y) * 0.3);
    } else {
      float depth = clamp((uWaterY - vLocal.y) / 0.3, 0.0, 1.0);
      color = mix(uShallow, uDeep, depth);
      float angle = atan(vLocal.z, vLocal.x);
      float line1 = abs(vLocal.y - (uWaterY - 0.05 + 0.012 * sin(angle * 18.0 + uTime * 1.4)));
      float line2 = abs(vLocal.y - (uWaterY - 0.13 + 0.01 * sin(angle * 14.0 - uTime * 1.1)));
      float aa = fwidth(vLocal.y) * 1.2;
      color = mix(color, uFoam, (1.0 - smoothstep(0.005 - aa, 0.005 + aa, line1)) * 0.85 + (1.0 - smoothstep(0.004 - aa, 0.004 + aa, line2)) * 0.45);
      color = mix(color, uFoam, smoothstep(uWaterY - 0.014 - aa, uWaterY - 0.014 + aa, vLocal.y) * 0.75);
    }
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`

const POINTS_VERTEX = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  uniform float uSize;
  uniform float uPixelRatio;
  uniform float uTwinkle;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    float pulse = 0.5 + 0.5 * sin(uTime * 2.4 + aPhase * 6.2831);
    vAlpha = mix(1.0, pulse, uTwinkle);
    gl_PointSize = max(1.0, uSize * uPixelRatio * (0.65 + 0.35 * vAlpha) / -mv.z);
  }
`

const POINTS_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uRing;
  uniform float uGlow;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float disc = 1.0 - smoothstep(0.3, 0.5, d);
    float ring = smoothstep(0.25, 0.35, d) * disc + (1.0 - smoothstep(0.06, 0.12, length(gl_PointCoord - vec2(0.36)))) * 0.8;
    float a = mix(disc, ring, uRing);
    a = mix(a, 1.0 - smoothstep(0.15, 0.5, d), uGlow);
    gl_FragColor = vec4(uColor, a * vAlpha);
    #include <colorspace_fragment>
  }
`

// Inverted hull: back faces pushed out along the normal in view space, scaled by distance so
// the line keeps the same width on screen
const OUTLINE_VERTEX = /* glsl */ `
  uniform float uWidth;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * normal);
    mv.xyz += n * uWidth * -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`

const OUTLINE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  void main() {
    gl_FragColor = vec4(uColor, 1.0);
    #include <colorspace_fragment>
  }
`

// --- Scene ---

/**
 * @param {HTMLCanvasElement} canvas
 * @param {ReturnType<import('@/lib/globeSeed').rollGlobe>} island the rolled globe, decor placed
 * @param {{ reducedMotion?: boolean, interactive?: boolean, transparent?: boolean, renderer?: THREE.WebGLRenderer, writingFont?: string|null }} [options]
 *   `writingFont`: a loaded CSS font family to trace the globe's writing (island.writingText,
 *   "hup.social" unless Sand Writing says otherwise) into the sand with; without one the beach
 *   stays blank. Passing a `renderer` builds a still: no loop, no observers, no
 *   input — the caller takes
 *   one snapshot() and disposes the scene, and the shared renderer outlives it
 */
export function createGlobeScene(canvas, island, { reducedMotion = false, interactive = true, transparent = false, renderer: sharedRenderer = null, writingFont = null } = {}) {
  const still = Boolean(sharedRenderer)
  const renderer = sharedRenderer || new THREE.WebGLRenderer({ canvas, antialias: true, alpha: transparent, powerPreference: 'high-performance' })
  if (!still) renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  if (transparent) renderer.setClearColor(0x000000, 0)

  const scene = new THREE.Scene()
  const preset = LIGHTS[island.light] || LIGHTS.day
  // Decor looks: a backdrop recolours the room, a finish changes the glass
  const backdrop = BACKDROPS[island.look?.backdrop] || null
  const finish = GLASS_FINISHES[island.look?.glass] || null
  // `let`: the decor pass swaps in its own stream so the builders below draw from it
  let rng = createRng(island.sceneSeed)
  const room = roomTexture(backdrop ? { ...preset, wall: backdrop.wall, table: backdrop.table } : preset, rng)
  if (!transparent) scene.background = room

  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 40)
  const target = new THREE.Vector3(0, -0.12, 0)

  const palette = island.biome.palette
  const shape = island.shape
  const gradientMap = makeGradientMap()
  const animators = []
  const pointLights = []

  // --- Materials ---
  const toonCache = new Map()
  const toon = (color, { map = null, side = THREE.FrontSide, flat = false, emissive = null, vertexColors = false } = {}) => {
    const key = `${color}|${map?.uuid}|${side}|${flat}|${emissive}|${vertexColors}`
    if (!toonCache.has(key)) {
      const material = new THREE.MeshToonMaterial({
        color, map, side, gradientMap, vertexColors,
        emissive: emissive || '#000000', emissiveIntensity: emissive ? 0.6 : 0,
      })
      // Toon has no flatShading switch; mesh() gives these faceted normals instead
      material.userData.flat = flat
      toonCache.set(key, material)
    }
    return toonCache.get(key)
  }
  const glow = (color) => new THREE.MeshBasicMaterial({ color })

  const outlined = []
  const mesh = (geometry, material, { cast = true, receive = false, outline = true } = {}) => {
    const first = Array.isArray(material) ? material[0] : material
    // The outline hull needs smooth, shared normals or it cracks open at every facet edge,
    // so a faceted mesh keeps its indexed original for the outline to use
    const hullGeometry = geometry
    if (first.userData?.flat && geometry.index) {
      geometry = geometry.toNonIndexed()
      geometry.computeVertexNormals()
    }
    const m = new THREE.Mesh(geometry, material)
    m.castShadow = cast
    m.receiveShadow = receive
    const solid = first.isMeshToonMaterial && first.side === THREE.FrontSide && hullGeometry.attributes.normal
    if (outline && solid) outlined.push({ mesh: m, hullGeometry })
    else if (hullGeometry !== geometry) hullGeometry.dispose()
    return m
  }

  const outlineMaterials = new Map()
  const outlineFor = (material) => {
    // Textured materials are white underneath; give them a warm ink instead of grey
    const ink = material.map ? OUTLINE_INK.clone() : material.color.clone().multiplyScalar(OUTLINE_DARKEN).lerp(OUTLINE_INK, 0.25)
    const key = ink.getHexString()
    if (!outlineMaterials.has(key)) {
      outlineMaterials.set(key, new THREE.ShaderMaterial({
        uniforms: { uColor: { value: ink }, uWidth: { value: OUTLINE_WIDTH } },
        vertexShader: OUTLINE_VERTEX,
        fragmentShader: OUTLINE_FRAGMENT,
        side: THREE.BackSide,
      }))
    }
    return outlineMaterials.get(key)
  }

  // --- Ground height ---
  const bumps = [0, 1, 2].map(() => ({ fx: rng.range(5, 11), fz: rng.range(5, 11), p: rng.range(0, 6.28) }))
  const landHeight = (x, z) => {
    const inland = shorelineZ(shape, x) - z
    if (inland <= 0) return Math.max(WATER_Y - 0.06, WATER_Y + 0.012 + inland * 0.8)
    const bump = bumps.reduce((sum, b) => sum + Math.sin(x * b.fx + b.p) * Math.cos(z * b.fz + b.p), 0)
    return WATER_Y + 0.012 + shape.rise * THREE.MathUtils.smoothstep(inland, 0, 0.45) + bump * 0.006 * Math.min(1, inland / 0.12)
  }
  const groundAt = (x, z) => new THREE.Vector3(x, landHeight(x, z), z)

  // --- Lights ---
  // Kept by name: lightning flashes it
  const hemi = new THREE.HemisphereLight(preset.sky, preset.ground, preset.hemi)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(preset.sun, preset.sunI)
  sun.position.set(...preset.sunPos)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  Object.assign(sun.shadow.camera, { left: -1.1, right: 1.1, top: 1.1, bottom: -1.1, near: 0.5, far: 8 })
  sun.shadow.bias = -0.002
  sun.shadow.normalBias = 0.02
  sun.shadow.radius = 5
  sun.shadow.intensity = 0.5
  scene.add(sun)

  const globe = new THREE.Group()
  scene.add(globe)
  const contents = new THREE.Group()
  globe.add(contents)

  // --- Stand: a fluted drum with a lighter lip ---
  const buildStand = () => {
    const stand = new THREE.Group()
    const base = island.base
    const fluted = stripeTexture([base.color, new THREE.Color(base.color).lerp(new THREE.Color(base.band), 0.45).getStyle()], 2)
    fluted.repeat.set(18, 1)
    const body = toon('#ffffff', { map: fluted })
    const lip = toon(base.band, { emissive: base.metal ? '#5a3f00' : base.sheen ? '#30303a' : null })
    const segments = 36
    const add = (geometry, material, y) => {
      const m = mesh(geometry, material, { cast: false, receive: true, outline: false })
      m.position.y = y
      stand.add(m)
    }
    add(new THREE.CylinderGeometry(0.72, 0.72, 0.04, segments), lip, STAND_TOP)
    add(new THREE.CylinderGeometry(0.7, 0.71, 0.2, segments, 1, true), body, STAND_TOP - 0.12)
    add(new THREE.CylinderGeometry(0.735, 0.74, 0.035, segments), toon(base.color), STAND_TOP - 0.235)
    return stand
  }
  globe.add(buildStand())

  // --- Floor: sand from wall to wall, sloping under the sea in front ---
  const buildFloor = () => {
    const rings = 28
    const segs = 128
    const positions = []
    const colors = []
    const ground = new THREE.Color(palette.ground)
    const shoreColor = new THREE.Color(palette.shore)
    const wet = new THREE.Color(palette.shore).multiplyScalar(0.84)
    for (let i = 0; i <= rings; i++) {
      const rf = i / rings
      for (let s = 0; s <= segs; s++) {
        const theta = (s / segs) * Math.PI * 2
        let x = Math.cos(theta) * rf * RIM_R
        let z = Math.sin(theta) * rf * RIM_R
        // Push out to meet the glass, which widens as the sand climbs toward the back
        let y = landHeight(x, z)
        const reach = (rf * Math.sqrt(BOWL_R * BOWL_R - y * y) * 0.997) / Math.max(1e-6, rf * RIM_R)
        x *= reach
        z *= reach
        y = landHeight(x, z)
        positions.push(x, y, z)
        const inland = shorelineZ(shape, x) - z
        const c = inland < 0.02 ? wet : ground.clone().lerp(shoreColor, 1 - THREE.MathUtils.smoothstep(inland, 0.04, 0.16))
        colors.push(c.r, c.g, c.b)
      }
    }
    const indices = []
    const row = segs + 1
    for (let i = 0; i < rings; i++) {
      for (let s = 0; s < segs; s++) {
        const a = i * row + s
        const b = a + row
        // Counter-clockwise seen from above, so the sand faces up
        indices.push(a, a + 1, b, a + 1, b + 1, b)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return mesh(geometry, toon('#ffffff', { vertexColors: true }), { cast: false, receive: true, outline: false })
  }
  contents.add(buildFloor())

  // --- Sea ---
  const shoreUniforms = {
    uTime: { value: 0 },
    uShoreZ: { value: shape.shoreZ },
    uShoreTilt: { value: shape.shoreTilt },
    uWaveK: { value: new THREE.Vector2(shape.waves[0].k, shape.waves[1].k) },
    uWaveAmp: { value: new THREE.Vector2(shape.waves[0].amp, shape.waves[1].amp) },
    uWavePhase: { value: new THREE.Vector2(shape.waves[0].phase, shape.waves[1].phase) },
    uRise: { value: shape.rise },
    uWaterY: { value: WATER_Y },
    uShallow: { value: new THREE.Color(palette.water) },
    uDeep: { value: new THREE.Color(palette.deep) },
    uFoam: { value: new THREE.Color(palette.foam) },
  }
  // Both shaders read the vertex position as globe-local, so transforms are baked into the
  // geometry and the meshes stay at the origin
  const surfaceGeometry = new THREE.CircleGeometry(RIM_R, 128)
  surfaceGeometry.rotateX(-Math.PI / 2)
  surfaceGeometry.translate(0, WATER_Y, 0)
  contents.add(new THREE.Mesh(surfaceGeometry, new THREE.ShaderMaterial({
    uniforms: { ...shoreUniforms, uRimR: { value: RIM_R } },
    vertexShader: LOCAL_VERTEX,
    fragmentShader: SURFACE_FRAGMENT,
  })))

  // The bowl starts above the highest sand so the cut through the beach shows at the back
  const bowlTop = WATER_Y + shape.rise + 0.04
  const bowlStart = Math.acos(bowlTop / BOWL_R)
  contents.add(new THREE.Mesh(
    new THREE.SphereGeometry(BOWL_R, 96, 32, 0, Math.PI * 2, bowlStart, Math.PI - bowlStart),
    new THREE.ShaderMaterial({
      uniforms: { ...shoreUniforms, uSand: { value: new THREE.Color(palette.shore) }, uSandDark: { value: new THREE.Color(palette.shore).multiplyScalar(0.86) } },
      vertexShader: LOCAL_VERTEX,
      fragmentShader: BOWL_FRAGMENT,
    }),
  ))

  // --- Props ---
  const P = palette
  const leafGeometry = (length, width) => {
    const geometry = new THREE.PlaneGeometry(length, width, 8, 2)
    geometry.translate(length / 2, 0, 0)
    geometry.rotateX(-Math.PI / 2)
    const pos = geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      const t = x / length
      // A saw edge along the frond, like palm leaflets
      const saw = 1 - 0.35 * Math.abs(Math.sin(t * Math.PI * 7))
      const taper = Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.08)), 0.8) * saw
      const zz = z * taper
      pos.setZ(i, zz)
      pos.setY(i, -0.95 * length * t * t + 0.3 * length * t - Math.abs(zz) * 0.6)
    }
    geometry.computeVertexNormals()
    return geometry
  }

  // A rounded rod between two points, for legs, arms and stalks
  const rod = (group, from, to, radius, material, options) => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const dir = b.clone().sub(a)
    const part = mesh(new THREE.CapsuleGeometry(radius, Math.max(0.0005, dir.length()), 3, 8), material, options)
    part.position.copy(a).add(b).multiplyScalar(0.5)
    part.quaternion.setFromUnitVectors(UP, dir.normalize())
    group.add(part)
    return part
  }

  // Sunbathers lie along x on a striped towel, head toward -x, one knee raised so the figure
  // still reads from the camera's low angle. The girl is propped up on her elbows with long hair
  // down her back, a two-piece and a sun hat beside her; the boy lies flat on a rolled pillow in
  // trunks, hands folded behind his head. Skin, hair and swimwear colours follow the variant.
  const sunbatherFigure = (prop, boy) => {
    const g = new THREE.Group()
    const skins = ['#f6d0b1', '#d9a07a', '#a9714f']
    const suits = boy ? ['#3f7be0', '#2fb38a', '#ff7a45'] : [P.accent, '#ff5b8a', '#4f8cff']
    const hairs = boy ? ['#3a2a20', '#d9a54a', '#1f1a1c'] : ['#6b3f26', '#f2c66d', '#2b2024']
    const skin = toon(skins[prop.variant % 3])
    const suit = toon(suits[(prop.variant + 1) % 3])
    const hair = toon(hairs[(prop.variant + 2) % 3])
    // A capsule between two points, for limbs and bodies
    const limb = (from, to, radius, material = skin, widen = 1) => {
      const a = new THREE.Vector3(...from)
      const b = new THREE.Vector3(...to)
      const dir = b.clone().sub(a)
      const part = mesh(new THREE.CapsuleGeometry(radius, Math.max(0.001, dir.length()), 4, 10), material)
      part.position.copy(a).add(b).multiplyScalar(0.5)
      part.quaternion.setFromUnitVectors(UP, dir.normalize())
      part.scale.z = widen
      g.add(part)
      return part
    }
    const ball = (radius, at, material, squash = [1, 1, 1]) => {
      const part = mesh(new THREE.SphereGeometry(radius, 14, 10), material)
      part.position.set(...at)
      part.scale.set(...squash)
      g.add(part)
      return part
    }

    const towel = mesh(new THREE.BoxGeometry(0.2, 0.003, 0.08), toon('#ffffff', { map: stripeTexture([suits[prop.variant % 3], '#ffffff'], 7, true) }), { cast: false, receive: true, outline: false })
    towel.position.y = 0.0015
    g.add(towel)
    if (boy) limb([-0.084, 0.008, -0.024], [-0.084, 0.008, 0.024], 0.0075, toon('#ffffff'))

    // Legs: one straight, one knee up
    limb([-0.002, 0.012, -0.0075], [0.038, 0.009, -0.008], 0.0072)
    limb([0.038, 0.009, -0.008], [0.076, 0.006, -0.009], 0.0056)
    ball(0.0056, [0.081, 0.009, -0.009], skin, [1.45, 0.75, 0.95])
    limb([-0.002, 0.012, 0.0075], [0.029, 0.044, 0.009], 0.0072)
    limb([0.029, 0.044, 0.009], [0.055, 0.0065, 0.01], 0.0056)
    ball(0.0056, [0.06, 0.007, 0.01], skin, [1.45, 0.75, 0.95])

    if (boy) {
      // Head on the pillow, face up; short hair over the crown and the back
      const head = ball(0.014, [-0.076, 0.024, 0], skin)
      const crown = mesh(new THREE.SphereGeometry(0.0148, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), hair)
      crown.rotation.z = Math.PI * 0.75
      crown.position.copy(head.position)
      g.add(crown)
      const shades = toon('#23344b')
      limb([-0.078, 0.038, -0.005], [-0.078, 0.038, 0.005], 0.0013, shades)
      for (const side of [-1, 1]) {
        ball(0.005, [-0.078, 0.037, side * 0.006], shades, [0.84, 0.4, 1.15])
        limb([-0.078, 0.036, side * 0.01], [-0.082, 0.028, side * 0.013], 0.0013, shades)
      }
      ball(0.0032, [-0.072, 0.037, 0], skin, [1.1, 0.8, 0.8])
      limb([-0.064, 0.019, 0], [-0.056, 0.017, 0], 0.0055)
      // Broad chest, trunks
      ball(0.02, [-0.044, 0.017, 0], skin, [1.18, 0.63, 1])
      ball(0.016, [-0.024, 0.015, 0], skin, [1.25, 0.67, 0.88])
      ball(0.016, [-0.006, 0.015, 0], suit, [1, 0.73, 1.04])
      ball(0.015, [-0.015, 0.015, 0], toon('#fff4d9'), [0.22, 0.76, 1.02])
      limb([-0.005, 0.014, -0.008], [0.013, 0.012, -0.008], 0.0084, suit)
      limb([-0.005, 0.016, 0.008], [0.01, 0.025, 0.0085], 0.0086, suit)
      // Hands folded behind his head
      ;[-1, 1].forEach((side) => {
        limb([-0.05, 0.017, side * 0.019], [-0.084, 0.021, side * 0.027], 0.005)
        limb([-0.084, 0.021, side * 0.027], [-0.086, 0.013, side * 0.007], 0.0045)
      })
    } else {
      // Propped up on her elbows like a beach poster, head tipped back to the sun: an hourglass
      // body (full hips, narrow waist), long wavy hair falling down her back onto the towel with
      // locks framing her face, sunglasses with a glint, blush and lips, a two-piece
      const blush = toon('#ff9fb0')
      limb([-0.012, 0.0145, 0], [0.001, 0.0145, 0], 0.0128, skin, 1.45)
      limb([-0.016, 0.017, 0], [-0.03, 0.023, 0], 0.0094, skin, 1.08)
      limb([-0.033, 0.026, 0], [-0.05, 0.035, 0], 0.0118, skin, 1.28)
      limb([-0.053, 0.038, 0], [-0.059, 0.044, 0], 0.0048)
      const head = ball(0.0132, [-0.066, 0.051, 0], skin)
      const crown = mesh(new THREE.SphereGeometry(0.0146, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), hair)
      crown.rotation.z = Math.PI * 0.62
      crown.position.copy(head.position)
      g.add(crown)
      // The cascade: soft lumps from the crown down her back, spreading where it meets the towel
      ;[
        [-0.074, 0.047, 0.0115, [1, 1, 1.25]],
        [-0.079, 0.038, 0.0118, [0.95, 1, 1.32]],
        [-0.083, 0.028, 0.0122, [1, 0.95, 1.38]],
        [-0.087, 0.018, 0.0128, [1.1, 0.85, 1.45]],
        [-0.092, 0.009, 0.0135, [1.35, 0.42, 1.55]],
        [-0.102, 0.006, 0.0115, [1.3, 0.35, 1.3]],
      ].forEach(([x, y, r, squash], i) => {
        // No outline on the lumps, so the hair reads as one flow rather than beads on a string
        const lock = mesh(new THREE.SphereGeometry(r, 16, 12), hair, { outline: false })
        lock.position.set(x, y, (i % 2 ? 1 : -1) * 0.0012)
        lock.scale.set(...squash)
        lock.rotation.z = 0.35
        g.add(lock)
      })
      // Locks falling past her cheeks
      ;[-1, 1].forEach((side) => limb([-0.068, 0.058, side * 0.0118], [-0.07, 0.04, side * 0.0135], 0.0038, hair))
      // Face: nose, sunglasses with a white glint, blush, lips
      ball(0.0026, [-0.0545, 0.0588, 0], skin)
      ;[-1, 1].forEach((side) => {
        ball(0.0047, [-0.0596, 0.0626, side * 0.0056], toon('#2b2b38'), [1, 0.42, 1])
        ball(0.0012, [-0.0588, 0.0646, side * 0.0056 - 0.0012], toon('#ffffff'), [1, 0.5, 1])
        ball(0.0028, [-0.0565, 0.0555, side * 0.0085], blush, [1, 0.35, 1])
      })
      limb([-0.0596, 0.0626, -0.0018], [-0.0596, 0.0626, 0.0018], 0.0009, toon('#2b2b38'))
      ball(0.0022, [-0.0535, 0.0545, 0], toon('#e0506e'), [1.3, 0.7, 1.6])
      // Two-piece: cups on the raised chest, a thin band between and over the shoulders
      ;[-1, 1].forEach((side) => {
        ball(0.0068, [-0.043, 0.0375, side * 0.0071], suit, [1, 0.8, 1])
        limb([-0.046, 0.0412, side * 0.0072], [-0.052, 0.037, side * 0.0125], 0.0011, suit)
      })
      limb([-0.043, 0.0372, -0.012], [-0.043, 0.0372, 0.012], 0.0017, suit)
      // High-cut bottoms: a thin strap around the hips and a V front narrowing toward the legs
      const strap = mesh(new THREE.TorusGeometry(0.0131, 0.0011, 6, 28), suit, { outline: false })
      strap.rotation.y = Math.PI / 2
      strap.scale.set(1.46, 1, 1)
      strap.position.set(-0.009, 0.0145, 0)
      g.add(strap)
      const front = mesh(new THREE.ConeGeometry(0.0118, 0.017, 16), suit)
      front.rotation.z = -Math.PI / 2
      front.scale.set(0.42, 1, 1.42)
      front.position.set(-0.0005, 0.0222, 0)
      g.add(front)
      // Arms back, elbows on the towel, forearms flat, hands resting
      ;[-1, 1].forEach((side) => {
        limb([-0.047, 0.032, side * 0.0165], [-0.061, 0.007, side * 0.024], 0.0043)
        limb([-0.061, 0.007, side * 0.024], [-0.042, 0.005, side * 0.027], 0.0038)
        ball(0.0042, [-0.0395, 0.005, side * 0.0272], skin, [1.35, 0.6, 1])
      })
      // Flip-flops at the foot of the towel
      ;[-1, 1].forEach((side) => {
        const sole = mesh(new THREE.CapsuleGeometry(0.0048, 0.01, 3, 8), toon(suits[(prop.variant + 2) % 3]), { outline: false })
        sole.rotation.set(Math.PI / 2, 0, Math.PI / 2 + side * 0.25)
        sole.scale.set(1, 1, 0.35)
        sole.position.set(0.108, 0.0015, side * 0.012)
        g.add(sole)
      })
    }

    // Her sun hat on the sand beside the towel
    if (!boy) {
      const straw = toon('#f1d38a')
      const brim = mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.0025, 20), straw)
      brim.position.set(-0.052, 0.0013, 0.056)
      g.add(brim)
      const top = mesh(new THREE.CylinderGeometry(0.0105, 0.0115, 0.009, 16), straw)
      top.position.set(-0.052, 0.0068, 0.056)
      g.add(top)
      const ribbon = mesh(new THREE.CylinderGeometry(0.0117, 0.0117, 0.0028, 16), suit, { outline: false })
      ribbon.position.set(-0.052, 0.004, 0.056)
      g.add(ribbon)
    }
    // Her own beach umbrella, planted behind the towel, when the beach has none to lie under
    if (prop.umbrella) {
      const shade = builders.umbrella()
      shade.scale.setScalar(1 / 1.15)
      shade.position.set(-0.012, 0, -0.074)
      g.add(shade)
    }
    // A touch larger than life, so the figure reads at globe size
    g.scale.setScalar(1.15)
    return g
  }

  // A logo planted in the beach like a sign: the bottom fifth sunk into a little mound of sand,
  // leaning a touch. `core` puts a white sheet inside the extrusion so cut-out letters read white.
  // The SVG's y runs down, so half a turn about x stands it upright with its lettering readable.
  const plantedMark = (prop, shapes, scale, color, core) => {
    const g = new THREE.Group()
    const geometry = new THREE.ExtrudeGeometry(shapes, {
      depth: 0.025 / scale, bevelEnabled: true, bevelThickness: 0.004 / scale, bevelSize: 0.0035 / scale, bevelSegments: 3, curveSegments: 10,
    })
    geometry.center()
    geometry.computeBoundingBox()
    const height = (geometry.boundingBox.max.y - geometry.boundingBox.min.y) * scale
    const mark = mesh(geometry, toon(color))
    mark.rotation.x = Math.PI
    mark.scale.setScalar(scale)
    const lean = new THREE.Group()
    lean.add(mark)
    if (core) {
      // Just under each face, so the cut-out letters are shallow and read white from any side
      ;[-1, 1].forEach((face) => {
        const sheet = mesh(new THREE.BoxGeometry(height * 0.88, height * 0.88, 0.002), toon('#ffffff'), { outline: false })
        sheet.position.z = face * 0.0095
        lean.add(sheet)
      })
    }
    // Sunk by a fifth of its height, tipped back a little and to one side by the variant
    lean.position.y = height * 0.5 - height * 0.2
    lean.rotation.set(-0.12, 0, (prop.variant - 1) * 0.07)
    g.add(lean)
    const mound = mesh(new THREE.SphereGeometry(0.034, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(P.ground))
    mound.scale.set(1.25, 0.32, 0.8)
    g.add(mound)
    return g
  }

  const builders = {
    palm: (prop) => {
      const g = new THREE.Group()
      const height = 0.42 + prop.variant * 0.03
      const lean = (prop.variant - 1) * 0.05 + 0.05
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, height * 0.55, 0), new THREE.Vector3(lean, height, 0))
      const segments = 7
      const dark = new THREE.Color(P.trunk).multiplyScalar(0.82).getStyle()
      for (let i = 0; i < segments; i++) {
        const p0 = curve.getPoint(i / segments)
        const p1 = curve.getPoint((i + 1) / segments)
        const dir = p1.clone().sub(p0)
        const length = dir.length()
        const r0 = 0.024 * (1 - (i / segments) * 0.35)
        const seg = mesh(new THREE.CylinderGeometry(r0 * 0.88, r0 * 1.08, length * 1.04, 8), toon(i % 2 ? P.trunk : dark, { flat: true }))
        seg.position.copy(p0).add(p1).multiplyScalar(0.5)
        seg.quaternion.setFromUnitVectors(UP, dir.normalize())
        g.add(seg)
      }
      const top = curve.getPoint(1)
      const fronds = 9
      for (let i = 0; i < fronds; i++) {
        const leaf = mesh(leafGeometry(0.2 + rng.range(-0.02, 0.03), 0.08), toon(i % 2 ? P.foliage : P.foliageDark, { side: THREE.DoubleSide }))
        leaf.position.copy(top)
        leaf.rotation.y = (i / fronds) * Math.PI * 2 + rng.range(-0.2, 0.2)
        leaf.rotation.z = rng.range(-0.1, 0.2)
        g.add(leaf)
      }
      for (let i = 0; i < 3; i++) {
        const nut = mesh(new THREE.SphereGeometry(0.016, 8, 6), toon('#8a5a36'))
        const a = (i / 3) * Math.PI * 2
        nut.position.set(top.x + Math.cos(a) * 0.018, top.y - 0.018, top.z + Math.sin(a) * 0.018)
        g.add(nut)
      }
      return g
    },
    maple: (prop) => {
      const g = new THREE.Group()
      const trunk = mesh(new THREE.CylinderGeometry(0.014, 0.022, 0.2, 7), toon(P.trunk, { flat: true }))
      trunk.position.y = 0.1
      g.add(trunk)
      for (let i = 0; i < 5; i++) {
        const blob = mesh(new THREE.IcosahedronGeometry(0.065 + rng.range(0, 0.025), 1), toon(i % 2 ? P.foliage : P.foliageDark, { flat: true }))
        const a = (i / 5) * Math.PI * 2
        blob.position.set(i === 4 ? 0 : Math.cos(a) * 0.05, 0.23 + (i === 4 ? 0.06 : rng.range(-0.02, 0.03)), i === 4 ? 0 : Math.sin(a) * 0.05)
        g.add(blob)
      }
      g.scale.setScalar(0.95 + prop.variant * 0.06)
      return g
    },
    pine: () => {
      const g = new THREE.Group()
      const trunk = mesh(new THREE.CylinderGeometry(0.012, 0.018, 0.07, 6), toon(P.trunk))
      trunk.position.y = 0.035
      g.add(trunk)
      ;[[0.095, 0.12, 0.11], [0.075, 0.1, 0.18], [0.052, 0.085, 0.245]].forEach(([r, h, y]) => {
        const tier = mesh(new THREE.ConeGeometry(r, h, 8), toon(P.foliage, { flat: true }))
        tier.position.y = y
        g.add(tier)
        const cap = mesh(new THREE.ConeGeometry(r * 0.62, h * 0.42, 8), toon('#ffffff', { flat: true }))
        cap.position.y = y + h * 0.3
        g.add(cap)
      })
      return g
    },
    cactus: (prop) => {
      const g = new THREE.Group()
      const green = toon(P.foliage)
      const body = mesh(new THREE.CapsuleGeometry(0.028, 0.18, 4, 10), green)
      body.position.y = 0.12
      g.add(body)
      for (let i = 0; i < Math.min(prop.variant + 1, 2); i++) {
        const side = i === 0 ? 1 : -1
        const elbow = mesh(new THREE.CapsuleGeometry(0.017, 0.045, 4, 8), green)
        elbow.rotation.z = Math.PI / 2
        elbow.position.set(side * 0.045, 0.09 + i * 0.04, 0)
        g.add(elbow)
        const up = mesh(new THREE.CapsuleGeometry(0.017, 0.055, 4, 8), green)
        up.position.set(side * 0.07, 0.13 + i * 0.04, 0)
        g.add(up)
      }
      const flower = mesh(new THREE.SphereGeometry(0.016, 8, 6), toon(P.accent))
      flower.position.y = 0.24
      g.add(flower)
      return g
    },
    lollipop: (prop) => {
      const g = new THREE.Group()
      const stick = mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.24, 6), toon('#ffffff'))
      stick.position.y = 0.12
      g.add(stick)
      const face = toon('#ffffff', { map: swirlTexture(P.foliage, prop.variant === 2 ? P.accent : '#ffffff') })
      const candy = mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.022, 28), [toon(P.foliage), face, face])
      candy.rotation.x = Math.PI / 2
      candy.position.y = 0.27
      g.add(candy)
      return g
    },
    umbrella: () => {
      const g = new THREE.Group()
      const pole = mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.26, 6), toon('#ffffff'))
      pole.position.y = 0.13
      g.add(pole)
      const canopy = mesh(new THREE.ConeGeometry(0.13, 0.06, 8, 1, true), toon('#ffffff', { map: stripeTexture([P.accent, '#ffffff'], 8), side: THREE.DoubleSide }))
      canopy.position.y = 0.255
      g.add(canopy)
      const tip = mesh(new THREE.SphereGeometry(0.01, 8, 6), toon(P.accent))
      tip.position.y = 0.29
      g.add(tip)
      g.rotation.z = 0.12
      return g
    },
    deckChair: () => {
      const g = new THREE.Group()
      const wood = toon('#e9c9a0', { flat: true })
      const fabric = toon('#ffffff', { map: stripeTexture([P.accent, '#ffffff'], 6), side: THREE.DoubleSide })
      const seat = mesh(new THREE.PlaneGeometry(0.1, 0.07), fabric)
      seat.rotation.x = -Math.PI / 2
      seat.position.set(0, 0.035, 0)
      g.add(seat)
      // The back hinges at the rear of the seat and leans away from it
      const hinge = new THREE.Group()
      hinge.position.set(-0.05, 0.035, 0)
      hinge.rotation.z = 0.6
      const back = mesh(new THREE.PlaneGeometry(0.07, 0.09), fabric)
      back.rotation.y = Math.PI / 2
      back.position.y = 0.045
      hinge.add(back)
      g.add(hinge)
      ;[[0.045, 0.032], [0.045, -0.032], [-0.075, 0.032], [-0.075, -0.032]].forEach(([x, z]) => {
        const leg = mesh(new THREE.BoxGeometry(0.007, 0.045, 0.007), wood)
        leg.position.set(x, 0.0225, z)
        g.add(leg)
      })
      return g
    },
    surfboard: () => {
      const g = new THREE.Group()
      const board = mesh(new THREE.CapsuleGeometry(0.026, 0.13, 4, 12), toon('#ffffff', { map: stripeTexture(['#8fe3d0', '#8fe3d0', '#8fe3d0', '#ffd23f', '#ff7a6b', '#8fe3d0', '#8fe3d0', '#8fe3d0'], 8, true) }))
      board.scale.z = 0.24
      board.position.y = 0.08
      board.rotation.z = 0.08
      g.add(board)
      return g
    },
    sandcastle: () => {
      const g = new THREE.Group()
      const sand = toon(new THREE.Color(P.shore).multiplyScalar(0.97).getStyle(), { flat: true })
      const base = mesh(new THREE.BoxGeometry(0.13, 0.045, 0.09), sand)
      base.position.y = 0.0225
      g.add(base)
      ;[[-0.05, -0.037], [0.05, -0.037], [-0.05, 0.037], [0.05, 0.037]].forEach(([x, z]) => {
        const tower = mesh(new THREE.CylinderGeometry(0.019, 0.022, 0.085, 8), sand)
        tower.position.set(x, 0.0425, z)
        g.add(tower)
        for (let i = 0; i < 4; i++) {
          const crenel = mesh(new THREE.BoxGeometry(0.009, 0.011, 0.009), sand)
          const a = (i / 4) * Math.PI * 2
          crenel.position.set(x + Math.cos(a) * 0.014, 0.09, z + Math.sin(a) * 0.014)
          g.add(crenel)
        }
      })
      const keep = mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.12, 8), sand)
      keep.position.y = 0.06
      g.add(keep)
      const roof = mesh(new THREE.ConeGeometry(0.03, 0.04, 8), sand)
      roof.position.y = 0.14
      g.add(roof)
      ;[-1, 1].forEach((side) => {
        const window = mesh(new THREE.BoxGeometry(0.008, 0.012, 0.004), toon('#8a6a4a'), { cast: false })
        window.position.set(side * 0.01, 0.08, 0.029)
        g.add(window)
      })
      const pole = mesh(new THREE.CylinderGeometry(0.002, 0.002, 0.05, 4), toon('#ffffff'))
      pole.position.y = 0.18
      g.add(pole)
      const flag = mesh(new THREE.ShapeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.03, -0.009), new THREE.Vector2(0, -0.018)])), toon(P.accent, { side: THREE.DoubleSide }))
      flag.position.set(0, 0.205, 0)
      g.add(flag)
      animators.push((t) => { flag.rotation.y = Math.sin(t * 3) * 0.3 })
      return g
    },
    drink: () => {
      const g = new THREE.Group()
      const table = mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.045, 10), toon('#ffffff'))
      table.position.y = 0.0225
      g.add(table)
      const nut = mesh(new THREE.SphereGeometry(0.024, 12, 10), toon('#7fc47a'))
      nut.position.y = 0.066
      g.add(nut)
      const straw = mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 5), toon(P.accent))
      straw.position.set(0.008, 0.095, 0)
      straw.rotation.z = -0.35
      g.add(straw)
      const brolly = mesh(new THREE.ConeGeometry(0.018, 0.01, 6), toon(P.accent, { flat: true }))
      brolly.position.set(-0.01, 0.1, 0)
      g.add(brolly)
      return g
    },
    beachBall: () => {
      const g = new THREE.Group()
      const ball = mesh(new THREE.SphereGeometry(0.028, 20, 14), toon('#ffffff', { map: stripeTexture(['#ff6b6b', '#ffffff', '#4fb6ff', '#ffffff', '#ffd23f', '#ffffff'], 6) }))
      ball.position.y = 0.028
      ball.rotation.z = 0.5
      g.add(ball)
      // The white caps where the panels meet, as on a real beach ball
      ;[1, -1].forEach((pole) => {
        const cap = mesh(new THREE.SphereGeometry(0.0285, 20, 6, 0, Math.PI * 2, 0, 0.32), toon('#ffffff'), { outline: false })
        cap.rotation.x = pole < 0 ? Math.PI : 0
        ball.add(cap)
      })
      return g
    },
    crab: () => {
      // Facing +x: a domed shell on a flat belly, three jointed legs a side, raised pincers that
      // snap now and then, and eyes on stalks. Takes nothing from `rng`.
      const g = new THREE.Group()
      const red = toon('#ff5a4a')
      const deep = toon('#d63f37')
      const belly = mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.006, 18), deep)
      belly.scale.z = 0.78
      belly.position.y = 0.012
      g.add(belly)
      const shell = mesh(new THREE.SphereGeometry(0.03, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), red)
      shell.scale.set(1, 0.62, 0.78)
      shell.position.y = 0.014
      g.add(shell)
      ;[-1, 1].forEach((side) => {
        for (let i = 0; i < 3; i++) {
          const x = -0.014 + i * 0.011
          const knee = [x - 0.004, 0.02, side * 0.034]
          rod(g, [x, 0.013, side * 0.02], knee, 0.0026, deep, { outline: false })
          rod(g, knee, [x - 0.009, 0.0015, side * 0.043], 0.0022, deep, { outline: false })
        }
        // Pincer: an arm up and forward, a fat claw, and a hinged tip that snaps
        const wrist = [0.04, 0.026, side * 0.026]
        rod(g, [0.022, 0.016, side * 0.016], wrist, 0.0036, red)
        const claw = mesh(new THREE.SphereGeometry(0.0095, 12, 8), red)
        claw.scale.set(1.35, 0.85, 0.8)
        claw.position.set(0.047, 0.027, side * 0.028)
        g.add(claw)
        const fixed = mesh(new THREE.ConeGeometry(0.0042, 0.014, 8), red)
        fixed.rotation.z = -Math.PI / 2
        fixed.position.set(0.06, 0.025, side * 0.028)
        g.add(fixed)
        const hinge = new THREE.Group()
        hinge.position.set(0.054, 0.031, side * 0.028)
        const tip = mesh(new THREE.ConeGeometry(0.0036, 0.013, 8), red)
        tip.rotation.z = -Math.PI / 2
        tip.position.x = 0.006
        hinge.add(tip)
        g.add(hinge)
        animators.push((t) => {
          const snap = Math.max(0, Math.sin(t * 2.4 + side)) ** 6
          hinge.rotation.z = 0.35 - snap * 0.35
        })
        // Eye on a stalk
        rod(g, [0.016, 0.026, side * 0.007], [0.02, 0.04, side * 0.009], 0.0016, deep, { outline: false })
        const eye = mesh(new THREE.SphereGeometry(0.0048, 10, 8), toon('#ffffff'))
        eye.position.set(0.02, 0.043, side * 0.009)
        g.add(eye)
        const pupil = mesh(new THREE.SphereGeometry(0.0026, 8, 6), toon('#2a2433'), { outline: false })
        pupil.position.set(0.0238, 0.0436, side * 0.009)
        g.add(pupil)
      })
      // Scuttles sideways around where it was placed
      const scuttle = new THREE.Group()
      scuttle.add(g)
      animators.push((t) => { g.position.z = Math.sin(t * 0.8) * 0.01 })
      return scuttle
    },
    starfish: (prop) => {
      // Five puffy arms that taper to round tips and curl up a little, a soft centre and a row
      // of pale bumps along each arm. Colour from the variant; takes nothing from `rng`.
      const g = new THREE.Group()
      const colors = [['#ff8a5c', '#ffd2bd'], ['#ff6f91', '#ffd0dc'], ['#ffb347', '#fff0c9']]
      const [body, bumpColor] = colors[prop.variant % colors.length]
      const skin = toon(body)
      const bump = toon(bumpColor)
      const arms = new THREE.Group()
      for (let i = 0; i < 5; i++) {
        const angle = (i / 5) * Math.PI * 2 + Math.PI / 2
        const arm = new THREE.Group()
        arm.rotation.y = -angle
        const limb = mesh(new THREE.ConeGeometry(0.0105, 0.036, 10), skin)
        limb.rotation.z = -Math.PI / 2 + 0.12
        limb.scale.set(1, 1, 0.55)
        limb.position.set(0.02, 0.006, 0)
        arm.add(limb)
        const tip = mesh(new THREE.SphereGeometry(0.0032, 8, 6), skin, { outline: false })
        tip.position.set(0.037, 0.0085, 0)
        arm.add(tip)
        ;[0.012, 0.021, 0.029].forEach((x, j) => {
          const dot = mesh(new THREE.SphereGeometry(0.0019 - j * 0.0003, 6, 5), bump, { outline: false })
          dot.position.set(x, 0.0095 - j * 0.0007 + x * 0.06, 0)
          arm.add(dot)
        })
        arms.add(arm)
      }
      g.add(arms)
      const centre = mesh(new THREE.SphereGeometry(0.0125, 14, 10), skin)
      centre.scale.y = 0.55
      centre.position.y = 0.006
      g.add(centre)
      const middle = mesh(new THREE.SphereGeometry(0.0028, 8, 6), bump, { outline: false })
      middle.position.y = 0.0128
      g.add(middle)
      g.scale.setScalar(1.35)
      return g
    },
    rocks: () => {
      const g = new THREE.Group()
      const n = 2 + Math.floor(rng.range(0, 2))
      for (let i = 0; i < n; i++) {
        const rock = mesh(new THREE.DodecahedronGeometry(0.026 + rng.range(0, 0.02), 0), toon(i % 2 ? '#b9b3c9' : '#a29cb4', { flat: true }))
        rock.position.set(rng.range(-0.035, 0.035), 0.01, rng.range(-0.035, 0.035))
        rock.scale.y = 0.7
        rock.rotation.set(rng.range(0, 3), rng.range(0, 3), 0)
        g.add(rock)
      }
      return g
    },
    hut: () => {
      const g = new THREE.Group()
      const walls = mesh(new THREE.CylinderGeometry(0.065, 0.07, 0.085, 10), toon('#e8c58f', { flat: true }))
      walls.position.y = 0.0425
      g.add(walls)
      const roof = mesh(new THREE.ConeGeometry(0.11, 0.095, 12), toon('#d9b25d', { flat: true }))
      roof.position.y = 0.132
      g.add(roof)
      const door = mesh(new THREE.BoxGeometry(0.026, 0.048, 0.01), toon('#7a5236'))
      door.position.set(0, 0.026, 0.066)
      g.add(door)
      return g
    },
    canoe: () => {
      const g = new THREE.Group()
      const hull = mesh(new THREE.SphereGeometry(0.05, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), toon(P.accent, { side: THREE.DoubleSide }))
      hull.scale.set(1.9, 0.5, 0.6)
      hull.position.y = 0.022
      g.add(hull)
      return g
    },
    mushrooms: () => {
      const g = new THREE.Group()
      for (let i = 0; i < 3; i++) {
        const s = 0.6 + i * 0.25
        const stem = mesh(new THREE.CylinderGeometry(0.007 * s, 0.009 * s, 0.03 * s, 6), toon('#fff6e6'))
        stem.position.set((i - 1) * 0.026, 0.015 * s, rng.range(-0.018, 0.018))
        g.add(stem)
        const cap = mesh(new THREE.SphereGeometry(0.019 * s, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), toon('#ff5b5b'))
        cap.position.set(stem.position.x, 0.03 * s, stem.position.z)
        g.add(cap)
      }
      return g
    },
    lantern: () => {
      const g = new THREE.Group()
      const post = mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.14, 6), toon('#4b3a3a'))
      post.position.y = 0.07
      g.add(post)
      const lamp = mesh(new THREE.BoxGeometry(0.024, 0.03, 0.024), glow(P.accent), { cast: false })
      lamp.position.y = 0.15
      g.add(lamp)
      const cap = mesh(new THREE.ConeGeometry(0.021, 0.016, 4), toon('#4b3a3a', { flat: true }))
      cap.position.y = 0.173
      cap.rotation.y = Math.PI / 4
      g.add(cap)
      if (island.light === 'night' && pointLights.length < 3) pointLights.push({ object: lamp, color: P.accent })
      return g
    },
    pumpkin: () => {
      const g = new THREE.Group()
      const body = mesh(new THREE.SphereGeometry(0.03, 12, 8), toon('#f28c28', { flat: true }))
      body.scale.y = 0.75
      body.position.y = 0.022
      g.add(body)
      const stem = mesh(new THREE.CylinderGeometry(0.004, 0.005, 0.014, 5), toon('#5d8a3a'))
      stem.position.y = 0.05
      g.add(stem)
      return g
    },
    bench: () => {
      const g = new THREE.Group()
      const wood = toon('#c58a5a', { flat: true })
      const seat = mesh(new THREE.BoxGeometry(0.12, 0.007, 0.034), wood)
      seat.position.y = 0.03
      g.add(seat)
      const back = mesh(new THREE.BoxGeometry(0.12, 0.026, 0.005), wood)
      back.position.set(0, 0.052, -0.017)
      g.add(back)
      ;[-0.05, 0.05].forEach((x) => {
        const leg = mesh(new THREE.BoxGeometry(0.007, 0.03, 0.03), toon('#4b3a3a'))
        leg.position.set(x, 0.015, 0)
        g.add(leg)
      })
      return g
    },
    snowman: () => {
      const g = new THREE.Group()
      const snow = toon('#ffffff')
      ;[[0.038, 0.034], [0.028, 0.09], [0.02, 0.132]].forEach(([r, y]) => {
        const ball = mesh(new THREE.SphereGeometry(r, 14, 10), snow)
        ball.position.y = y
        g.add(ball)
      })
      const nose = mesh(new THREE.ConeGeometry(0.005, 0.022, 6), toon('#ff8c2b'))
      nose.rotation.x = Math.PI / 2
      nose.position.set(0, 0.132, 0.028)
      g.add(nose)
      ;[-1, 1].forEach((side) => {
        const eye = mesh(new THREE.SphereGeometry(0.0035, 6, 6), toon('#2b2b38'))
        eye.position.set(side * 0.008, 0.14, 0.018)
        g.add(eye)
      })
      const scarf = mesh(new THREE.TorusGeometry(0.022, 0.006, 6, 16), toon(P.accent))
      scarf.rotation.x = Math.PI / 2
      scarf.position.y = 0.113
      g.add(scarf)
      return g
    },
    igloo: () => {
      const g = new THREE.Group()
      const ice = toon('#f4f9ff', { flat: true })
      g.add(mesh(new THREE.SphereGeometry(0.077, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), ice))
      const tunnel = mesh(new THREE.SphereGeometry(0.034, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), ice)
      tunnel.scale.z = 1.3
      tunnel.position.z = 0.064
      g.add(tunnel)
      const door = mesh(new THREE.CircleGeometry(0.019, 12, 0, Math.PI), toon('#3a4a66', { side: THREE.DoubleSide }), { cast: false })
      door.position.set(0, 0, 0.108)
      g.add(door)
      return g
    },
    present: () => {
      const g = new THREE.Group()
      const box = mesh(new THREE.BoxGeometry(0.043, 0.038, 0.043), toon(P.accent))
      box.position.y = 0.019
      g.add(box)
      ;[[0.045, 0.04, 0.009], [0.009, 0.04, 0.045]].forEach(([w, h, d]) => {
        const ribbon = mesh(new THREE.BoxGeometry(w, h, d), toon('#ffffff'))
        ribbon.position.y = 0.019
        g.add(ribbon)
      })
      return g
    },
    tent: () => {
      const g = new THREE.Group()
      const tent = mesh(new THREE.ConeGeometry(0.095, 0.13, 4), toon('#ffffff', { map: stripeTexture([P.accent, '#fff3e0'], 8), flat: true }))
      tent.rotation.y = Math.PI / 4
      tent.position.y = 0.065
      g.add(tent)
      // A triangle pointing up, leaned back to lie on the sloping front face
      const door = mesh(new THREE.CircleGeometry(0.026, 3), toon('#3d2f2a'), { cast: false })
      door.position.set(0, 0.024, 0.057)
      door.rotation.set(-0.48, 0, Math.PI / 2)
      g.add(door)
      return g
    },
    jar: () => {
      const points = [[0, 0], [0.021, 0], [0.03, 0.021], [0.026, 0.043], [0.014, 0.053], [0.016, 0.062]].map(([x, y]) => new THREE.Vector2(x, y))
      const g = new THREE.Group()
      g.add(mesh(new THREE.LatheGeometry(points, 12), toon('#d98a5a', { side: THREE.DoubleSide })))
      return g
    },
    cupcake: () => {
      const g = new THREE.Group()
      const wrapper = mesh(new THREE.CylinderGeometry(0.038, 0.029, 0.043, 14), toon('#ffffff', { map: stripeTexture([P.accent, '#ffffff'], 12) }))
      wrapper.position.y = 0.0215
      g.add(wrapper)
      const frosting = mesh(new THREE.SphereGeometry(0.043, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), toon('#fff0f6'))
      frosting.position.y = 0.043
      g.add(frosting)
      const cherry = mesh(new THREE.SphereGeometry(0.011, 10, 8), toon('#ff3b5c'))
      cherry.position.y = 0.09
      g.add(cherry)
      return g
    },
    candyCane: () => {
      const path = new THREE.CurvePath()
      path.add(new THREE.LineCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.13, 0)))
      path.add(new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0.13, 0), new THREE.Vector3(0, 0.175, 0), new THREE.Vector3(0.03, 0.165, 0)))
      const texture = stripeTexture(['#ff4d6d', '#ffffff'], 2)
      texture.repeat.set(10, 1)
      const g = new THREE.Group()
      g.add(mesh(new THREE.TubeGeometry(path, 32, 0.01, 8), toon('#ffffff', { map: texture })))
      return g
    },
    gumdrops: () => {
      const g = new THREE.Group()
      ;['#7ad9ff', '#ffd23f', '#9cf27a'].forEach((color, i) => {
        const drop = mesh(new THREE.SphereGeometry(0.019, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), toon(color))
        drop.scale.y = 1.3
        drop.position.set((i - 1) * 0.034, 0, rng.range(-0.017, 0.017))
        g.add(drop)
      })
      return g
    },
    campfire: () => {
      const g = new THREE.Group()
      for (let i = 0; i < 7; i++) {
        const stone = mesh(new THREE.DodecahedronGeometry(0.01, 0), toon('#8d8aa0', { flat: true }))
        const a = (i / 7) * Math.PI * 2
        stone.position.set(Math.cos(a) * 0.034, 0.007, Math.sin(a) * 0.034)
        g.add(stone)
      }
      ;[0.4, -0.4].forEach((rot) => {
        const log = mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 6), toon('#7a5236'))
        log.rotation.set(Math.PI / 2, 0, rot)
        log.position.y = 0.007
        g.add(log)
      })
      const outer = mesh(new THREE.ConeGeometry(0.019, 0.05, 7), glow('#ff9a3c'), { cast: false })
      outer.position.y = 0.03
      g.add(outer)
      const inner = mesh(new THREE.ConeGeometry(0.01, 0.034, 7), glow('#ffe36b'), { cast: false })
      inner.position.y = 0.024
      g.add(inner)
      animators.push((t) => {
        outer.scale.y = 1 + Math.sin(t * 11) * 0.12 + Math.sin(t * 7.3) * 0.08
        inner.scale.y = 1 + Math.sin(t * 13 + 1) * 0.15
      })
      pointLights.unshift({ object: outer, color: '#ffa860', strength: 1.4 })
      return g
    },
    chest: () => {
      const g = new THREE.Group()
      const wood = toon('#9a6337', { flat: true })
      const gold = toon('#ffd34d', { emissive: '#6b4a00' })
      const body = mesh(new THREE.BoxGeometry(0.077, 0.043, 0.052), wood)
      body.position.y = 0.0215
      g.add(body)
      const lid = mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.077, 10, 1, false, 0, Math.PI), wood)
      lid.rotation.z = Math.PI / 2
      lid.position.y = 0.043
      g.add(lid)
      const band = mesh(new THREE.BoxGeometry(0.01, 0.045, 0.054), gold)
      band.position.y = 0.0225
      g.add(band)
      for (let i = 0; i < 6; i++) {
        const coin = mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.003, 10), gold)
        coin.position.set(rng.range(-0.017, 0.07), 0.002 + i * 0.001, rng.range(0.026, 0.06))
        coin.rotation.x = rng.range(-0.2, 0.2)
        g.add(coin)
      }
      return g
    },
    lighthouse: () => {
      const g = new THREE.Group()
      const tower = mesh(new THREE.CylinderGeometry(0.03, 0.047, 0.26, 14), toon('#ffffff', { map: stripeTexture(['#ff5b6b', '#ffffff'], 6, true) }))
      tower.position.y = 0.13
      g.add(tower)
      const deck = mesh(new THREE.CylinderGeometry(0.043, 0.043, 0.01, 14), toon('#3d3d55'))
      deck.position.y = 0.265
      g.add(deck)
      const lamp = mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.034, 10), glow('#fff2a8'), { cast: false })
      lamp.position.y = 0.287
      g.add(lamp)
      const roof = mesh(new THREE.ConeGeometry(0.034, 0.04, 14), toon('#ff5b6b'))
      roof.position.y = 0.324
      g.add(roof)
      if (island.light === 'night') pointLights.unshift({ object: lamp, color: '#fff2a8', strength: 1.2 })
      return g
    },
    // --- Decor only (HupGlobeDecor) ---
    sunbather: (prop) => sunbatherFigure(prop, false),
    sunbatherBoy: (prop) => sunbatherFigure(prop, true),
    upLogo: (prop) => plantedMark(prop, upMarkShapes(), 0.0023, '#8296f2', true),
    luksoLogo: (prop) => plantedMark(prop, luksoMarkShapes(), 0.0045, '#fe005b', false),
    flamingo: () => {
      const g = new THREE.Group()
      const pink = toon('#ff8fb1')
      const dark = toon('#f2668f', { flat: true })
      const leg = mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.075, 5), dark)
      leg.position.y = 0.0375
      g.add(leg)
      const tucked = mesh(new THREE.CylinderGeometry(0.0028, 0.0028, 0.034, 5), dark)
      tucked.position.set(0.008, 0.064, 0.006)
      tucked.rotation.z = 1.1
      g.add(tucked)
      const body = mesh(new THREE.SphereGeometry(0.026, 12, 10), pink)
      body.scale.set(1.35, 0.85, 0.9)
      body.position.y = 0.088
      g.add(body)
      const tail = mesh(new THREE.ConeGeometry(0.011, 0.026, 8), dark)
      tail.rotation.z = Math.PI / 2 + 0.4
      tail.position.set(-0.038, 0.095, 0)
      g.add(tail)
      const neckCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.026, 0.096, 0), new THREE.Vector3(0.04, 0.128, 0),
        new THREE.Vector3(0.02, 0.152, 0), new THREE.Vector3(0.033, 0.178, 0),
      ])
      g.add(mesh(new THREE.TubeGeometry(neckCurve, 14, 0.0052, 6), pink))
      const head = mesh(new THREE.SphereGeometry(0.0105, 10, 8), pink)
      head.position.set(0.035, 0.182, 0)
      g.add(head)
      const beak = mesh(new THREE.ConeGeometry(0.0052, 0.017, 6), toon('#2f2a33'))
      beak.rotation.z = -Math.PI / 2 - 0.6
      beak.position.set(0.047, 0.176, 0)
      g.add(beak)
      return g
    },
    gnome: (prop) => {
      const g = new THREE.Group()
      const hats = ['#e2403f', '#4f8cff', '#3fae66']
      const body = mesh(new THREE.CylinderGeometry(0.014, 0.02, 0.034, 10), toon('#5b7bd6'))
      body.position.y = 0.017
      g.add(body)
      const beard = mesh(new THREE.ConeGeometry(0.014, 0.026, 10), toon('#ffffff'))
      beard.rotation.x = Math.PI
      beard.position.set(0, 0.036, 0.006)
      g.add(beard)
      const face = mesh(new THREE.SphereGeometry(0.011, 10, 8), toon('#ffd2b0'))
      face.position.y = 0.05
      g.add(face)
      const nose = mesh(new THREE.SphereGeometry(0.004, 6, 6), toon('#ff9f8a'))
      nose.position.set(0, 0.049, 0.011)
      g.add(nose)
      const hat = mesh(new THREE.ConeGeometry(0.013, 0.04, 10), toon(hats[prop.variant % hats.length]))
      hat.position.y = 0.078
      hat.rotation.z = 0.12
      g.add(hat)
      return g
    },
    balloon: (prop) => {
      const g = new THREE.Group()
      const ride = new THREE.Group()
      ride.position.y = 0.34
      const stripes = [[P.accent, '#ffffff'], ['#ff6b6b', '#ffe66d'], ['#6ec3ff', '#ffffff']][prop.variant % 3]
      const envelope = mesh(new THREE.SphereGeometry(0.055, 16, 12), toon('#ffffff', { map: stripeTexture(stripes, 8) }))
      envelope.scale.y = 1.15
      envelope.position.y = 0.07
      ride.add(envelope)
      const throat = mesh(new THREE.ConeGeometry(0.03, 0.03, 12), toon(stripes[0]))
      throat.rotation.x = Math.PI
      throat.position.y = 0.012
      ride.add(throat)
      ;[[-1, -1], [-1, 1], [1, -1], [1, 1]].forEach(([sx, sz]) => {
        const rope = mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.036, 4), toon('#6b5040'), { outline: false })
        rope.position.set(sx * 0.009, -0.016, sz * 0.009)
        ride.add(rope)
      })
      const basket = mesh(new THREE.BoxGeometry(0.024, 0.018, 0.024), toon('#b98a5a', { flat: true }))
      basket.position.y = -0.04
      ride.add(basket)
      g.add(ride)
      const phase = prop.rotation
      animators.push((t) => {
        ride.position.y = 0.34 + Math.sin(t * 0.9 + phase) * 0.012
        ride.rotation.y = t * 0.15 + phase
      })
      return g
    },
  }

  // Upright props mostly face the viewer, so the stage reads from the front
  const FACE_FRONT = new Set(['deckChair', 'tent', 'hut', 'bench', 'snowman', 'sandcastle', 'surfboard', 'igloo'])
  for (const prop of island.props) {
    const build = builders[prop.type]
    if (!build) continue
    const object = build(prop)
    object.position.copy(groundAt(prop.x, prop.z))
    object.position.y -= 0.004
    object.rotation.y = FACE_FRONT.has(prop.type) ? rng.range(-0.5, 0.5) + (prop.type === 'deckChair' ? -Math.PI / 2 + 0.4 : 0) : prop.rotation
    object.scale.multiplyScalar(prop.scale * PROP_SCALE)
    contents.add(object)
  }

  // --- Decor ---
  // Built from a stream of its own, then the scene's stream is put back, so the creatures and
  // particles below roll exactly as they would without any decor
  if (island.decor?.length) {
    const sceneRng = rng
    rng = createRng(keccak256(stringToBytes(`${island.sceneSeed}:decor`)))
    for (const prop of island.decor) {
      const build = builders[prop.type]
      if (!build) continue
      const object = build(prop)
      object.position.copy(groundAt(prop.x, prop.z))
      object.position.y -= 0.004
      // Figures and badges face the viewer; the sunbather lies along the beach
      object.rotation.y = FACE_FRONT.has(prop.type) || ['gnome', 'luksoLogo', 'upLogo', 'sunbather', 'sunbatherBoy'].includes(prop.type) ? rng.range(-0.45, 0.45) : prop.rotation
      // Under an umbrella the towel lies square to its pole, so a turn can't swing her into it
      if (prop.type === 'sunbather') object.rotation.y = object.rotation.y * 0.2 - 0.32
      object.scale.multiplyScalar(prop.scale * PROP_SCALE)
      contents.add(object)
    }
    rng = sceneRng
  }

  // --- Writing in the sand ---
  // The globe's writing traced into the beach the way a finger would: a darker groove with a lit
  // lip, on a thin skin that follows the sand's slope, in the strip rollGlobe kept clear for it.
  // It takes nothing from `rng`, so the rest of the scene rolls exactly as before.
  if (writingFont && island.writing && island.writingText) {
    const zone = island.writing
    const night = island.light === 'night'
    const groove = new THREE.Color(palette.ground).multiplyScalar(night ? 0.45 : 0.55).getStyle()
    const texture = canvasTexture((g, w, h) => {
      const text = island.writingText
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.lineJoin = 'round'
      let size = h * 0.8
      g.font = `700 ${size}px ${writingFont}`
      size = Math.min(size, (size * w * 0.92) / g.measureText(text).width)
      g.font = `700 ${size}px ${writingFont}`
      g.lineWidth = size * 0.045
      const draw = (color, alpha, dy) => {
        g.globalAlpha = alpha
        g.fillStyle = color
        g.strokeStyle = color
        g.fillText(text, w / 2, h / 2 + dy)
        g.strokeText(text, w / 2, h / 2 + dy)
      }
      // The lip toward the viewer catches the light; the groove sits just behind it
      draw('#ffffff', night ? 0.18 : 0.55, size * 0.04)
      draw(groove, night ? 0.7 : 0.78, 0)
      g.globalAlpha = 1
    }, 1024, 348)
    texture.wrapS = THREE.ClampToEdgeWrapping
    texture.wrapT = THREE.ClampToEdgeWrapping

    const geometry = new THREE.PlaneGeometry(zone.width, zone.depth, 40, 14)
    geometry.rotateX(-Math.PI / 2)
    const pos = geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + zone.x
      const z = pos.getZ(i) + zone.z
      pos.setXYZ(i, x, landHeight(x, z) + 0.0025, z)
    }
    geometry.computeVertexNormals()
    const writing = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }))
    writing.renderOrder = 1
    contents.add(writing)
  }

  // --- Landmarks floating in the glass ---
  if (island.landmark.id === 'rainbow') {
    const bands = ['#ff6b6b', '#ffb347', '#ffe66d', '#7ee081', '#6ec3ff', '#b28dff']
    const rainbow = new THREE.Group()
    bands.forEach((color, i) => {
      rainbow.add(new THREE.Mesh(new THREE.TorusGeometry(0.5 - i * 0.022, 0.012, 6, 48, Math.PI), new THREE.MeshBasicMaterial({ color })))
    })
    ;[-1, 1].forEach((side) => {
      for (let i = 0; i < 3; i++) {
        const puff = mesh(new THREE.SphereGeometry(0.045 - i * 0.009, 10, 8), toon('#ffffff'), { cast: false })
        puff.position.set(side * 0.445 + (i - 1) * 0.04, 0.01 + (i === 1 ? 0.018 : 0), 0)
        rainbow.add(puff)
      }
    })
    rainbow.position.set(0, WATER_Y + shape.rise, -0.4)
    contents.add(rainbow)
  }
  if (island.landmark.id === 'moon') {
    const moon = mesh(new THREE.SphereGeometry(0.07, 20, 14), glow('#fff4c2'), { cast: false })
    moon.position.set(0.36, 0.5, -0.26)
    contents.add(moon)
    const halo = new THREE.Mesh(new THREE.CircleGeometry(0.14, 32), new THREE.MeshBasicMaterial({ map: radialTexture('255, 244, 194', 0.7), transparent: true, depthWrite: false }))
    halo.position.copy(moon.position)
    contents.add(halo)
    const inverse = new THREE.Quaternion()
    animators.push(() => { halo.quaternion.copy(camera.quaternion).premultiply(inverse.copy(globe.quaternion).invert()) })
  }

  // Warm lights for the night: the campfire, the lighthouse lamp, lanterns
  for (const { object, color, strength = 1 } of pointLights.slice(0, 3)) {
    const light = new THREE.PointLight(color, 0.45 * strength, 0.8, 1.8)
    object.updateWorldMatrix(true, false)
    object.getWorldPosition(light.position)
    contents.worldToLocal(light.position)
    contents.add(light)
    const flicker = light.position.x * 20
    animators.push((t) => { light.intensity = 0.45 * strength * (1 + Math.sin(t * 9 + flicker) * 0.08) })
  }

  // --- Creatures ---
  const creature = island.creature
  const buildFish = () => {
    const g = new THREE.Group()
    const body = mesh(new THREE.SphereGeometry(0.05, 16, 12), toon(creature.body), { cast: false })
    body.scale.set(1.3, 0.95, 0.62)
    g.add(body)
    const finMat = toon(creature.fin, { side: THREE.DoubleSide })
    // A fan tail: the cone's tip at the body, its wide end trailing
    const tailPivot = new THREE.Group()
    tailPivot.position.x = -0.055
    const tail = mesh(new THREE.ConeGeometry(0.05, 0.065, 4), finMat, { cast: false })
    tail.rotation.z = -Math.PI / 2
    tail.scale.z = 0.22
    tail.position.x = -0.03
    tailPivot.add(tail)
    g.add(tailPivot)
    const dorsal = mesh(new THREE.ConeGeometry(0.02, 0.04, 3), finMat, { cast: false })
    dorsal.position.set(-0.008, 0.05, 0)
    dorsal.rotation.z = 0.5
    dorsal.scale.z = 0.3
    g.add(dorsal)
    if (creature.name === 'Koi') {
      ;[[0.02, 0.025, 0.012], [-0.025, 0.02, -0.014]].forEach(([x, y, z]) => {
        const spot = mesh(new THREE.SphereGeometry(0.018, 8, 6), toon(creature.fin), { cast: false })
        spot.position.set(x, y, z)
        spot.scale.set(1.2, 0.5, 0.8)
        g.add(spot)
      })
    }
    ;[-1, 1].forEach((side) => {
      const fin = mesh(new THREE.ConeGeometry(0.012, 0.03, 3), finMat, { cast: false })
      fin.position.set(0.005, -0.02, side * 0.03)
      fin.rotation.set(side * 0.9, 0, 2.2)
      g.add(fin)
      const eye = mesh(new THREE.SphereGeometry(0.008, 8, 6), toon('#2a2433'), { cast: false })
      eye.position.set(0.044, 0.013, side * 0.024)
      g.add(eye)
    })
    return { group: g, wag: tailPivot }
  }

  const buildBird = () => {
    const g = new THREE.Group()
    const body = mesh(new THREE.SphereGeometry(0.03, 12, 10), toon(creature.body), { cast: false })
    body.scale.set(1.4, 0.9, 0.9)
    g.add(body)
    const head = mesh(new THREE.SphereGeometry(0.02, 10, 8), toon(creature.body), { cast: false })
    head.position.set(0.04, 0.015, 0)
    g.add(head)
    const beak = mesh(new THREE.ConeGeometry(0.007, 0.02, 5), toon(creature.fin), { cast: false })
    beak.rotation.z = -Math.PI / 2
    beak.position.set(0.064, 0.013, 0)
    g.add(beak)
    const wings = []
    ;[-1, 1].forEach((side) => {
      const pivot = new THREE.Group()
      pivot.position.set(0, 0.01, side * 0.012)
      const wing = mesh(new THREE.BoxGeometry(0.04, 0.004, 0.05), toon(creature.body), { cast: false })
      wing.position.z = side * 0.025
      pivot.add(wing)
      g.add(pivot)
      wings.push({ pivot, side })
    })
    return { group: g, wings }
  }

  const buildJelly = () => {
    const g = new THREE.Group()
    const bell = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: creature.body, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    )
    g.add(bell)
    const tentacles = []
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2
      const tentacle = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.0015, 0.07, 4), new THREE.MeshBasicMaterial({ color: creature.fin, transparent: true, opacity: 0.8 }))
      tentacle.position.set(Math.cos(a) * 0.025, -0.035, Math.sin(a) * 0.025)
      g.add(tentacle)
      tentacles.push(tentacle)
    }
    return { group: g, bell, tentacles }
  }

  // One shared orbit, spaced evenly around it, so the school never swims through itself
  const direction = rng.chance(0.5) ? 1 : -1
  const speed = (creature.type === 'bird' ? 0.45 : 0.28) + rng.range(0, 0.08)
  const startPhase = rng.range(0, Math.PI * 2)
  for (let i = 0; i < creature.count; i++) {
    const radius = 0.36 + rng.range(-0.04, 0.06)
    const height = (creature.type === 'bird' ? 0.42 : 0.16) + rng.range(-0.03, 0.12)
    const phase = startPhase + (i / creature.count) * Math.PI * 2

    if (creature.type === 'jellyfish') {
      const jelly = buildJelly()
      jelly.group.scale.setScalar(CREATURE_SCALE * 0.8)
      const home = new THREE.Vector3(rng.range(-0.35, 0.35), rng.range(0.05, 0.38), rng.range(-0.3, 0.2))
      contents.add(jelly.group)
      animators.push((t) => {
        const pulse = Math.sin(t * 2.2 + phase)
        jelly.group.position.set(home.x + Math.sin(t * 0.3 + phase) * 0.05, home.y + pulse * 0.03, home.z + Math.cos(t * 0.25 + phase) * 0.05)
        jelly.bell.scale.set(1 + pulse * 0.08, 1 - pulse * 0.1, 1 + pulse * 0.08)
        jelly.tentacles.forEach((tentacle, k) => { tentacle.rotation.x = Math.sin(t * 3 + k) * 0.25 })
      })
      continue
    }

    const built = creature.type === 'bird' ? buildBird() : buildFish()
    built.group.scale.setScalar(creature.type === 'bird' ? CREATURE_SCALE * 0.75 : CREATURE_SCALE)
    contents.add(built.group)
    animators.push((t) => {
      const a = phase + t * speed * direction
      const x = Math.cos(a) * radius
      const z = Math.sin(a) * radius
      // Tangent of the orbit; +x on the model is its nose
      const tx = -Math.sin(a) * direction
      const tz = Math.cos(a) * direction
      built.group.position.set(x, height + Math.sin(t * 1.4 + phase) * 0.025, z)
      built.group.rotation.set(0, Math.atan2(-tz, tx), Math.sin(t * 1.4 + phase) * 0.12)
      if (built.wag) built.wag.rotation.y = Math.sin(t * 8 + phase) * 0.5
      if (built.wings) built.wings.forEach(({ pivot, side }) => { pivot.rotation.x = side * Math.sin(t * 14 + phase) * 0.7 })
    })
  }

  // --- Particles ---
  const particleSpec = PARTICLES[island.particles]
  let pointsUniforms = null
  if (particleSpec) {
    const count = particleSpec.count
    const positions = new Float32Array(count * 3)
    const phases = new Float32Array(count)
    const velocity = new Float32Array(count * 3)
    const floor = WATER_Y + shape.rise + 0.04
    const spawn = (i, anywhere) => {
      for (let tries = 0; tries < 30; tries++) {
        const x = rng.range(-0.85, 0.85)
        const z = rng.range(-0.85, 0.85)
        const y = anywhere ? rng.range(floor, SKY_TOP) : particleSpec.motion === 'rise' ? floor : SKY_TOP
        if (x * x + y * y + z * z < 0.84 * 0.84) {
          positions.set([x, y, z], i * 3)
          return
        }
      }
      positions.set([0, 0.2, 0], i * 3)
    }
    for (let i = 0; i < count; i++) {
      spawn(i, true)
      phases[i] = rng.next()
      velocity.set([rng.range(-1, 1), rng.range(0.5, 1), rng.range(-1, 1)], i * 3)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1))
    pointsUniforms = {
      uTime: { value: 0 },
      uSize: { value: particleSpec.size },
      uPixelRatio: { value: 1 },
      uTwinkle: { value: particleSpec.twinkle },
      uColor: { value: new THREE.Color(particleSpec.color) },
      uRing: { value: particleSpec.ring ? 1 : 0 },
      uGlow: { value: particleSpec.glow ? 1 : 0 },
    }
    const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
      uniforms: pointsUniforms,
      vertexShader: POINTS_VERTEX,
      fragmentShader: POINTS_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: particleSpec.glow ? THREE.AdditiveBlending : THREE.NormalBlending,
    }))
    points.renderOrder = 1
    contents.add(points)

    const uniforms = pointsUniforms
    const outside = (x, y, z) => x * x + y * y + z * z > 0.86 * 0.86
    animators.push((t, dt) => {
      uniforms.uTime.value = t
      if (!dt) return
      for (let i = 0; i < count; i++) {
        const k = i * 3
        const swirl = Math.sin(t * 0.9 + phases[i] * 6.28)
        if (particleSpec.motion === 'fall') {
          positions[k] += (velocity[k] * 0.02 + swirl * 0.03) * dt
          positions[k + 1] -= velocity[k + 1] * (island.particles === 'snow' ? 0.09 : 0.06) * dt
          positions[k + 2] += velocity[k + 2] * 0.02 * dt
        } else if (particleSpec.motion === 'rise') {
          positions[k] += swirl * 0.02 * dt
          positions[k + 1] += velocity[k + 1] * 0.08 * dt
        } else if (particleSpec.motion === 'wander') {
          positions[k] += Math.sin(t * 0.7 + phases[i] * 9) * 0.04 * dt
          positions[k + 1] += Math.cos(t * 0.5 + phases[i] * 7) * 0.03 * dt
          positions[k + 2] += Math.sin(t * 0.6 + phases[i] * 5) * 0.04 * dt
        } else {
          positions[k] += velocity[k] * 0.012 * dt
          positions[k + 1] += swirl * 0.01 * dt
          positions[k + 2] += velocity[k + 2] * 0.012 * dt
        }
        const y = positions[k + 1]
        if (y < floor - 0.02 || y > SKY_TOP + 0.02 || outside(positions[k], y, positions[k + 2])) {
          spawn(i, particleSpec.motion === 'drift' || particleSpec.motion === 'wander')
        }
      }
      geometry.attributes.position.needsUpdate = true
    })
  }

  // --- Weather (HupGlobeDecor) ---
  // Built from streams of its own and driven purely by time, so a still at a fixed moment always
  // looks the same and the rolled scene around it never shifts. Lines are fat lines (pixel widths),
  // since plain WebGL lines are one pixel thin.
  const weather = island.look?.weather
  if (weather) {
    const weatherRng = createRng(keccak256(stringToBytes(`${island.sceneSeed}:weather`)))
    const lineMaterials = []
    const fatLine = (color, width, opacity, additive = false) => {
      const material = new LineMaterial({ color, linewidth: width, transparent: true, opacity, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending })
      lineMaterials.push(material)
      return material
    }
    const pixels = new THREE.Vector2()
    animators.push(() => {
      renderer.getSize(pixels)
      for (const material of lineMaterials) material.resolution.copy(pixels)
    })
    const floor = WATER_Y + shape.rise + 0.02
    // Inside the glass, with a margin so nothing pokes through it
    const insideAt = (y, margin = 0.08) => Math.sqrt(Math.max(0, (GLASS_R - margin) ** 2 - y * y))

    // A cloud of soft puffs under the top of the glass
    const cloud = (color) => {
      const group = new THREE.Group()
      const puffs = [[0, 0, 0, 0.11], [-0.12, -0.02, 0.02, 0.085], [0.12, -0.015, -0.01, 0.09], [-0.05, 0.04, -0.03, 0.08], [0.06, 0.035, 0.03, 0.075], [-0.2, -0.04, 0, 0.06], [0.2, -0.035, 0.02, 0.06]]
      for (const [x, y, z, r] of puffs) {
        const puff = mesh(new THREE.SphereGeometry(r, 14, 10), toon(color), { cast: false })
        puff.position.set(x, y, z)
        puff.scale.y = 0.72
        group.add(puff)
      }
      group.position.set(0, 0.56, -0.05)
      group.scale.setScalar(1.3)
      contents.add(group)
      return group
    }

    if (weather === 'rain' || weather === 'lightning') {
      const storm = weather === 'lightning'
      const sky = cloud(storm ? '#7d8599' : '#c3cad8')
      const top = sky.position.y - 0.06
      const drops = []
      for (let i = 0; i < 150; i++) {
        const y0 = weatherRng.range(floor, top)
        const r = Math.sqrt(weatherRng.next()) * insideAt(y0, 0.14)
        const angle = weatherRng.range(0, Math.PI * 2)
        drops.push({ x: Math.cos(angle) * r * 0.85, z: Math.sin(angle) * r * 0.85, phase: weatherRng.next(), speed: weatherRng.range(0.85, 1.15) })
      }
      const positions = new Float32Array(drops.length * 6)
      const geometry = new LineSegmentsGeometry()
      geometry.setPositions(positions)
      const rain = new LineSegments2(geometry, fatLine(storm ? '#8fa6d6' : '#9cc0f0', 2.2, 0.85))
      rain.renderOrder = 1
      rain.frustumCulled = false
      contents.add(rain)
      const fall = 1.1
      const streak = 0.05
      animators.push((t) => {
        drops.forEach((drop, i) => {
          const span = top - floor
          const y = top - (((t * fall * drop.speed) / span + drop.phase) % 1) * span
          positions.set([drop.x, y, drop.z, drop.x + 0.006, y + streak, drop.z], i * 6)
        })
        geometry.setPositions(positions)
      })

      if (storm) {
        // A bolt every few seconds, its own jagged shape each strike, and a flash that lights the globe
        const period = 3.4
        const visible = 0.28
        const boltGeometry = new LineGeometry()
        boltGeometry.setPositions(new Float32Array(36))
        const glowBolt = new Line2(boltGeometry, fatLine('#ffcf3a', 9, 0.6))
        const coreBolt = new Line2(boltGeometry, fatLine('#fffbe0', 3.2, 1))
        for (const bolt of [glowBolt, coreBolt]) {
          bolt.renderOrder = 1
          bolt.frustumCulled = false
          bolt.visible = false
          contents.add(bolt)
        }
        const baseHemi = hemi.intensity
        let strikeShown = -1
        animators.push((t) => {
          const strike = Math.floor(t / period)
          const into = t - strike * period
          const on = into < visible
          glowBolt.visible = coreBolt.visible = on
          // Two quick pulses, like a real flash
          const flash = on ? Math.max(0, 1 - into / visible) * (into < 0.06 || into > 0.1 ? 1 : 0.4) : 0
          hemi.intensity = baseHemi * (1 + flash * 0.8)
          if (!on || strike === strikeShown) return
          strikeShown = strike
          const boltRng = createRng(keccak256(stringToBytes(`${island.sceneSeed}:bolt:${strike}`)))
          const x0 = boltRng.range(-0.18, 0.18)
          const z0 = boltRng.range(-0.15, 0.1)
          const points = []
          for (let i = 0; i < 12; i++) {
            const f = i / 11
            const y = top - f * (top - floor)
            const jag = i === 0 || i === 11 ? 0 : boltRng.range(-0.045, 0.045)
            points.push(x0 + jag + f * boltRng.range(-0.02, 0.02), y, z0 + boltRng.range(-0.02, 0.02))
          }
          boltGeometry.setPositions(points)
        })
      }
    }

    if (weather === 'pinkElectric') {
      // A plasma ball: a glowing pink orb, and arcs crackling out from it to the glass
      const core = new THREE.Vector3(0, 0.5, 0)
      const orb = mesh(new THREE.SphereGeometry(0.045, 20, 14), glow('#ff5fd6'), { cast: false })
      orb.position.copy(core)
      contents.add(orb)
      const halo = new THREE.Mesh(new THREE.CircleGeometry(0.13, 32), new THREE.MeshBasicMaterial({ map: radialTexture('255, 90, 220', 0.85), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))
      halo.position.copy(core)
      halo.renderOrder = 1
      contents.add(halo)
      const inverse = new THREE.Quaternion()
      animators.push((t) => {
        halo.quaternion.copy(camera.quaternion).premultiply(inverse.copy(globe.quaternion).invert())
        halo.scale.setScalar(1 + Math.sin(t * 9) * 0.06)
      })
      const ARC_COUNT = 6
      const SEGMENTS = 14
      const arcs = []
      for (let i = 0; i < ARC_COUNT; i++) {
        const geometry = new LineGeometry()
        geometry.setPositions(new Float32Array((SEGMENTS + 1) * 3))
        const glowArc = new Line2(geometry, fatLine('#ff1fb8', 7, 0.5))
        const coreArc = new Line2(geometry, fatLine('#ff9ae8', 2.2, 1))
        for (const arc of [glowArc, coreArc]) {
          arc.renderOrder = 1
          arc.frustumCulled = false
          contents.add(arc)
        }
        arcs.push({ geometry, glowArc, coreArc })
      }
      const towards = new THREE.Vector3()
      const side = new THREE.Vector3()
      const up = new THREE.Vector3()
      let tickShown = -1
      animators.push((t) => {
        // New arcs about twelve times a second, each wandering from where it was
        const tick = Math.floor(t * 12)
        if (tick === tickShown) return
        tickShown = tick
        arcs.forEach((arc, i) => {
          const arcRng = createRng(keccak256(stringToBytes(`${island.sceneSeed}:arc:${i}:${Math.floor(tick / 6)}`)))
          const jitterRng = createRng(keccak256(stringToBytes(`${island.sceneSeed}:jag:${i}:${tick}`)))
          // Toward a point on the inside of the glass, mostly above the sand
          const theta = arcRng.range(0, Math.PI * 2)
          const lift = arcRng.range(-0.2, 0.85)
          towards.set(Math.cos(theta) * Math.sqrt(1 - lift * lift), lift, Math.sin(theta) * Math.sqrt(1 - lift * lift)).normalize()
          const end = towards.clone().multiplyScalar(GLASS_R - 0.03)
          if (end.y < floor + 0.05) end.y = floor + 0.05
          side.crossVectors(towards, UP).normalize()
          if (side.lengthSq() < 0.01) side.set(1, 0, 0)
          up.crossVectors(side, towards).normalize()
          const points = []
          for (let s = 0; s <= SEGMENTS; s++) {
            const f = s / SEGMENTS
            const p = core.clone().lerp(end, f)
            const amount = Math.sin(f * Math.PI) * 0.06
            p.addScaledVector(side, jitterRng.range(-amount, amount)).addScaledVector(up, jitterRng.range(-amount, amount))
            points.push(p.x, p.y, p.z)
          }
          arc.geometry.setPositions(points)
          const flicker = 0.65 + jitterRng.next() * 0.35
          arc.glowArc.material.opacity = 0.5 * flicker
          arc.coreArc.material.opacity = flicker
        })
      })
      // A soft pink light from the orb, so the island catches the glow
      const light = new THREE.PointLight('#ff6ad5', 0.6, 1.4, 1.6)
      light.position.copy(core)
      contents.add(light)
    }
  }

  // --- Outlines ---
  for (const { mesh: solid, hullGeometry } of outlined) {
    const hull = new THREE.Mesh(hullGeometry, outlineFor(Array.isArray(solid.material) ? solid.material[0] : solid.material))
    hull.raycast = () => {}
    solid.add(hull)
  }

  // --- Glass ---
  const glassMaterial = (side, strength) => new THREE.ShaderMaterial({
    uniforms: {
      uTint: { value: new THREE.Color(finish?.tint || preset.glass) },
      uRim: { value: new THREE.Color(finish?.rim || preset.rim) },
      uStrength: { value: strength },
      uFill: { value: finish?.fill ?? 0 },
      uFrost: { value: finish?.frost ?? 0 },
    },
    vertexShader: GLASS_VERTEX,
    fragmentShader: GLASS_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side,
  })
  const glassGeometry = new THREE.SphereGeometry(GLASS_R, 72, 48)
  const glassBack = new THREE.Mesh(glassGeometry, glassMaterial(THREE.BackSide, 0.4))
  glassBack.renderOrder = 2
  globe.add(glassBack)
  const glassFront = new THREE.Mesh(glassGeometry, glassMaterial(THREE.FrontSide, 1))
  glassFront.renderOrder = 3
  globe.add(glassFront)

  // --- Contact shadow on the table ---
  const tableShadow = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), new THREE.MeshBasicMaterial({ map: radialTexture('150, 70, 100', 0.32), transparent: true, depthWrite: false }))
  tableShadow.rotation.x = -Math.PI / 2
  tableShadow.position.y = STAND_TOP - 0.255
  scene.add(tableShadow)

  // --- Camera framing ---
  let width = 1
  let height = 1
  const frame = (aspect) => {
    camera.aspect = aspect
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2)
    const fitHeight = 1.16 / Math.tan(halfFov)
    const fitWidth = 1.1 / (Math.tan(halfFov) * aspect)
    camera.position.set(0, 0.55, Math.max(fitHeight, fitWidth))
    camera.lookAt(target)
    camera.updateProjectionMatrix()
  }
  const syncPointSize = () => {
    if (pointsUniforms) pointsUniforms.uPixelRatio.value = renderer.getPixelRatio()
  }
  const resize = () => {
    const rect = canvas.getBoundingClientRect()
    width = Math.max(1, Math.round(rect.width))
    height = Math.max(1, Math.round(rect.height))
    renderer.setSize(width, height, false)
    syncPointSize()
    frame(width / height)
    if (!running) render()
  }

  // --- Interaction ---
  let yaw = 0.35
  let tilt = 0
  let spin = 0
  let tiltTarget = 0
  let dragging = false
  let lastX = 0
  let lastY = 0
  let idle = IDLE_BEFORE_SPIN
  const onPointerDown = (event) => {
    dragging = true
    lastX = event.clientX
    lastY = event.clientY
    spin = 0
    canvas.setPointerCapture?.(event.pointerId)
  }
  const onPointerMove = (event) => {
    if (!dragging) return
    const dx = event.clientX - lastX
    const dy = event.clientY - lastY
    lastX = event.clientX
    lastY = event.clientY
    yaw += dx * DRAG_SPIN
    spin = dx * DRAG_SPIN * 60
    tiltTarget = THREE.MathUtils.clamp(tiltTarget + dy * DRAG_SPIN * 0.6, -TILT_LIMIT, TILT_LIMIT)
    idle = 0
  }
  const onPointerUp = (event) => {
    dragging = false
    canvas.releasePointerCapture?.(event.pointerId)
  }
  const listening = interactive && !still
  if (listening) {
    canvas.addEventListener('pointerdown', onPointerDown)
    canvas.addEventListener('pointermove', onPointerMove)
    canvas.addEventListener('pointerup', onPointerUp)
    canvas.addEventListener('pointercancel', onPointerUp)
  }

  // --- Loop ---
  const update = (t, dt) => {
    shoreUniforms.uTime.value = t
    if (!dragging) {
      idle += dt
      spin *= Math.exp(-SPIN_FRICTION * dt)
      yaw += spin * dt
      if (!reducedMotion && idle > IDLE_BEFORE_SPIN) yaw += AUTO_SPIN * dt * Math.min(1, (idle - IDLE_BEFORE_SPIN) / 1.5)
      if (idle > 0.6) tiltTarget *= Math.exp(-2 * dt)
    }
    tilt += (tiltTarget - tilt) * Math.min(1, dt * 8)
    globe.rotation.set(tilt, yaw, 0)
    for (const animate of animators) animate(t, dt)
  }
  const render = () => renderer.render(scene, camera)

  let raf = 0
  let running = false
  let visible = true
  let clock = 0
  let last = 0
  const tick = (now) => {
    raf = requestAnimationFrame(tick)
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0)
    last = now
    clock += reducedMotion ? dt * 0.4 : dt
    update(clock, dt)
    render()
  }
  const start = () => {
    if (running || !visible || document.hidden) return
    running = true
    last = 0
    raf = requestAnimationFrame(tick)
  }
  const stop = () => {
    running = false
    cancelAnimationFrame(raf)
  }
  const onVisibility = () => (document.hidden ? stop() : start())
  let intersection = null
  let observer = null
  update(0, 0)
  if (!still) {
    document.addEventListener('visibilitychange', onVisibility)
    intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) start()
      else stop()
    })
    intersection.observe(canvas)
    observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()
    start()
  }

  return {
    /**
     * Renders a square still at a fixed angle and moment, so the same island always
     * produces the same picture. Returns a data URL (PNG unless `type` says otherwise).
     */
    snapshot({ size = 1024, type = 'image/png', quality } = {}) {
      const saved = { yaw, tilt, tiltTarget, clock, ratio: renderer.getPixelRatio() }
      yaw = SNAPSHOT_YAW
      tilt = 0
      tiltTarget = 0
      renderer.setPixelRatio(1)
      renderer.setSize(size, size, false)
      syncPointSize()
      frame(1)
      globe.rotation.set(0, yaw, 0)
      for (const animate of animators) animate(SNAPSHOT_TIME, 0)
      shoreUniforms.uTime.value = SNAPSHOT_TIME
      render()
      const url = renderer.domElement.toDataURL(type, quality)
      if (still) return url
      ;({ yaw, tilt, tiltTarget, clock } = saved)
      renderer.setPixelRatio(saved.ratio)
      renderer.setSize(width, height, false)
      syncPointSize()
      frame(width / height)
      update(clock, 0)
      render()
      return url
    },

    /** Binary glTF of the globe for wallets and marketplaces that show 3D. */
    async exportGlb() {
      const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
      for (const animate of animators) animate(SNAPSHOT_TIME, 0)
      const copy = globe.clone(true)
      copy.rotation.set(0, 0, 0)
      const swap = (material) => {
        if (material.isShaderMaterial) {
          if (material.uniforms.uSand) return new THREE.MeshStandardMaterial({ color: palette.shore, roughness: 0.9 })
          if (material.uniforms.uShoreZ) return new THREE.MeshStandardMaterial({ color: palette.water, roughness: 0.3 })
          if (material.side === THREE.BackSide) return null
          return new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.18, transmission: 0.9 })
        }
        if (material.isMeshToonMaterial) {
          return new THREE.MeshStandardMaterial({ color: material.color, map: material.map, vertexColors: material.vertexColors, side: material.side, roughness: 0.85 })
        }
        return material
      }
      const drop = []
      copy.traverse((obj) => {
        if (obj.isPoints || obj.isLight) {
          drop.push(obj)
          return
        }
        if (!obj.isMesh) return
        if (obj.material.uniforms?.uWidth) {
          drop.push(obj)
          return
        }
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map((m) => swap(m) || m)
          return
        }
        const next = swap(obj.material)
        if (next) obj.material = next
        else drop.push(obj)
      })
      drop.forEach((obj) => obj.parent?.remove(obj))
      return new Promise((resolve, reject) => {
        new GLTFExporter().parse(copy, resolve, reject, { binary: true })
      })
    },

    dispose() {
      stop()
      observer?.disconnect()
      intersection?.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      if (listening) {
        canvas.removeEventListener('pointerdown', onPointerDown)
        canvas.removeEventListener('pointermove', onPointerMove)
        canvas.removeEventListener('pointerup', onPointerUp)
        canvas.removeEventListener('pointercancel', onPointerUp)
      }
      disposeObject(scene)
      room.dispose()
      gradientMap.dispose()
      if (!still) renderer.dispose()
    },
  }
}
