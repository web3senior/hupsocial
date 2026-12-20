/**
 * @file components/island/propKit.js
 * @description The toon props (components/island/propBuilders: sunbathers, flamingos, gnomes…) put
 * together with the island's own toon materials and ink outlines. Props are built in small "globe
 * units"; `GLOBE_SCALE` turns them into island metres. Animated props (a bobbing balloon, a
 * flickering campfire) hand back their animators to run each frame.
 */

import * as THREE from 'three'
import { createPropBuilders } from './propBuilders'
import { propDetails } from './propDetails'
import { PALETTE, gradientMap, outline } from './toon'

/** Globe units to island metres: a sunbather's towel comes out about 2 m long. */
export const GLOBE_SCALE = 9

const biome = { ...PALETTE, ground: PALETTE.grass }

const toonCache = new Map()
const toon = (color, { map = null, side = THREE.FrontSide, flat = false, emissive = null, vertexColors = false } = {}) => {
  const key = `${color}|${map?.uuid}|${side}|${flat}|${emissive}|${vertexColors}`
  if (!toonCache.has(key)) {
    const material = new THREE.MeshToonMaterial({
      color,
      map,
      side,
      gradientMap: gradientMap(),
      vertexColors,
      emissive: emissive || '#000000',
      emissiveIntensity: emissive ? 0.6 : 0,
    })
    material.userData.flat = flat
    toonCache.set(key, material)
  }
  return toonCache.get(key)
}

const glowCache = new Map()
const glow = (color) => {
  if (!glowCache.has(color)) glowCache.set(color, new THREE.MeshBasicMaterial({ color }))
  return glowCache.get(color)
}

// Textured materials are white underneath: their outline takes the warm wood ink instead
const TEXTURED_INK = '#c9935c'

/** A mesh, with the island's screen-space outline hull added as a child. */
const mesh = (geometry, material, { cast = true, receive = false, outline: line = true } = {}) => {
  const first = Array.isArray(material) ? material[0] : material
  let body = geometry
  // A faceted mesh draws from a split copy; the hull keeps the smooth original so it doesn't crack
  if (first.userData?.flat && geometry.index) {
    body = geometry.toNonIndexed()
    body.computeVertexNormals()
  }
  const m = new THREE.Mesh(body, material)
  m.castShadow = cast
  m.receiveShadow = receive
  if (line && first.isMeshToonMaterial && first.side === THREE.FrontSide && geometry.attributes.normal) {
    m.add(new THREE.Mesh(geometry, outline(first.map ? TEXTURED_INK : `#${first.color.getHexString()}`)))
  }
  return m
}

/** A small seeded stream (mulberry32 over a string hash): the builders only ask it for `range`. */
const seededRange = (text) => {
  let s = 2166136261
  for (let i = 0; i < text.length; i++) s = Math.imul(s ^ text.charCodeAt(i), 16777619) >>> 0
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return { range: (min, max) => min + next() * (max - min) }
}

/**
 * One prop, ready to place: `{ object, animators }`. The same `seed` always builds the same
 * thing (props that roll their leaves or stones draw from it).
 */
export function buildGlobeProp(type, { variant = 0, umbrella = false, seed = 1 } = {}) {
  const rng = seededRange(`island:${type}:${seed}`)
  const animators = []
  const builders = createPropBuilders({ mesh, toon, glow, palette: biome, random: () => rng, animators, pointLights: [], night: false })
  const build = builders[type]
  if (!build) return null
  const object = build({ type, variant, umbrella, rotation: 0, scale: 1 })
  object.scale.multiplyScalar(GLOBE_SCALE)
  // Keep the new trim attached to the moving basket and crab shell.
  const anchor = object.getObjectByName('trimAnchor') ?? object
  const details = propDetails(type, anchor, object.scale.x)
  if (details) {
    const trim = mesh(details, toon('#ffffff', { vertexColors: true }), { outline: false })
    trim.scale.setScalar(1 / object.scale.x)
    anchor.add(trim)
  }
  return { object, animators }
}

/** Islander rigs own their skeleton and outfit, but share the body template. */
export function disposeGlobeProp(object) {
  if (object.userData.disposeIslander) {
    object.userData.disposeIslander()
    return
  }
  if (object.isMesh) object.geometry.dispose()
  for (const child of object.children) disposeGlobeProp(child)
}
