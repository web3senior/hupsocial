/**
 * @file components/island/islanderFigure.js
 * @description The players' own figures on Hup Island, in the same toon style as the beach-goers
 * (propBuilders' beachFigure) but dressed for a day out rather than a swim, so a player never
 * reads as one of the island's own wanderers. `islanderLook(seed, gender)` picks everything from
 * a player's presence id, so everyone sees the same person, and the figure (a girl or a boy) from
 * what they chose, else from the seed too: build (adult women and men), skin, hair
 * (waves, ponytail, bob, bun; quiff, buzz, curls, tied back) and its colour, a top (crop top, tee,
 * an open aloha shirt over a bikini or a bare chest, a swimsuit, a tank), shorts (denim cut-offs,
 * board shorts, chinos), shoes (sneakers, slides, flip-flops), a hat (straw sun hat, cap either
 * way round, bucket hat), sunglasses worn or pushed up, or eyes with brows and lashes, and the
 * little things: earrings, a necklace, a watch or a bangle, freckles, a beard.
 *
 * `buildIslander(look)` builds it in metres, standing on y = 0 and facing +Z, and returns the
 * joints to animate (`rig`). Each rigid part's meshes are merged by material once built, so a
 * crowd of players stays cheap to draw.
 */

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { surfacePatch } from './figureGeometry'
import { GENDERS } from './islandSocial'
import { gradientMap, outline, toon } from './toon'

const UP = new THREE.Vector3(0, 1, 0)
// Players stand a little taller than the beach-goers, and their heads a little bigger, so they read
// from the follow camera
const FIGURE_SCALE = 1.06
const HEAD_SCALE = 1.22

// --- The look ---

const SKINS = ['#ffe0c7', '#f6d0b1', '#e8b48e', '#d9a07a', '#b97c55', '#8d5a3b']
const HAIR = ['#1f1a1c', '#3a2a20', '#5a3420', '#8a4a2a', '#c98b4a', '#e8c27a', '#f1e2b8']
const DYED = ['#ff7eb3', '#5aa9ff', '#b48bff', '#6fdca6']
const EYES = ['#5b3a24', '#3b6fa8', '#4c7a3c', '#2a1d18', '#7a5a3a']
const TOPS = ['#ff6f91', '#62d2f2', '#ffc46b', '#a98bff', '#6fdca6', '#fff6ea', '#ff7a45', '#2f3a4f', '#ffffff', '#f4e04d', '#e94e5b']
const ALOHA = [
  ['#2fb3c9', '#ff6f91', '#fff1c9'],
  ['#ff7a45', '#fff1c9', '#2f8f5a'],
  ['#2f3a4f', '#ff9cc2', '#6fdca6'],
  ['#fff1c9', '#e94e5b', '#2fb38a'],
  ['#6a5acd', '#ffd84a', '#ff9cc2'],
]
const SWIM = ['#ff4f7e', '#232027', '#2fb3c9', '#ffd84a', '#ffffff', '#ff7a45']
const DENIM = ['#4f7ad1', '#3a5a9a', '#9cb8e0']
const SHORTS = ['#e8dcc0', '#2fb38a', '#ff7a45', '#232733', '#ff6f91', '#62d2f2', '#a98bff']
const SHOES = ['#ffffff', '#232733', '#ff6f91', '#62d2f2', '#ffc46b', '#e94e5b']

/** A small seeded stream (mulberry32 over a string hash), returning 0–1. */
const stream = (text) => {
  let s = 2166136261
  for (let i = 0; i < text.length; i++) s = Math.imul(s ^ text.charCodeAt(i), 16777619) >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The person behind a seed: who they are, whatever they choose to be on the island. */
const selfOf = (seed) => {
  const random = stream(`islander:${seed}`)
  const pick = (list) => list[Math.floor(random() * list.length)]
  const chance = (p) => random() < p
  return {
    gender: chance(0.5) ? 'girl' : 'boy',
    skin: pick(SKINS),
    hairColor: chance(0.08) ? pick(DYED) : pick(HAIR),
    eyes: pick(EYES),
    freckles: chance(0.22),
  }
}

/** What a seed is until its player chooses: a girl or a boy, half and half. */
export const defaultGender = (seed) => selfOf(seed).gender

/**
 * Everything about how a player looks, from their presence id (or name): the same seed always
 * gives the same person. `gender` is the figure the player chose ('girl' or 'boy'); left out, the
 * seed picks. Their skin, eyes, hair colour and freckles are theirs either way; what a girl and a
 * boy of one seed wear is drawn apart, so switching back always gives the same outfit again.
 */
export function islanderLook(seed, gender) {
  const self = selfOf(seed)
  const woman = (GENDERS.includes(gender) ? gender : self.gender) === 'girl'
  const random = stream(`islander:${seed}:${woman ? 'girl' : 'boy'}`)
  const pick = (list) => list[Math.floor(random() * list.length)]
  const chance = (p) => random() < p
  const hair = woman ? pick(['waves', 'ponytail', 'bob', 'bun']) : pick(['quiff', 'buzz', 'curls', 'tied'])
  const top = woman ? pick(['crop', 'tee', 'aloha', 'swimsuit']) : pick(['tee', 'tank', 'aloha', 'shirtless'])
  let bottom
  if (woman) bottom = top === 'swimsuit' ? 'none' : top === 'aloha' ? pick(['bikini', 'denim']) : pick(['denim', 'shorts'])
  else bottom = pick(['board', 'chino'])
  let hat = 'none'
  if (woman && (hair === 'waves' || hair === 'bob')) hat = pick(['none', 'none', 'sunhat', 'cap', 'bucket'])
  else if (woman && hair === 'ponytail') hat = pick(['none', 'none', 'cap'])
  else if (!woman && hair !== 'tied') hat = pick(['none', 'none', 'cap', 'capBack', 'bucket'])
  else if (!woman) hat = pick(['none', 'none', 'bucket'])
  // Sunglasses on the nose, pushed up on the head (never under a hat), or none
  let shades = hat === 'sunhat' || chance(0.4) ? 'on' : chance(0.4) ? 'up' : 'none'
  if (shades === 'up' && hat !== 'none') shades = 'none'
  return {
    woman,
    skin: self.skin,
    hair,
    hairColor: self.hairColor,
    eyes: self.eyes,
    top,
    topColor: pick(TOPS),
    trim: pick(TOPS),
    aloha: pick(ALOHA),
    swim: pick(SWIM),
    bottom,
    bottomColor: bottom === 'denim' ? pick(DENIM) : pick(SHORTS),
    stripe: pick(TOPS),
    shoes: pick(['sneakers', 'slides', 'flipflops']),
    shoeColor: pick(SHOES),
    hat,
    hatColor: pick(TOPS),
    shades,
    lens: pick(['#1d2733', '#3c2a3a', '#2a4a5a', '#5a2a3a']),
    earrings: woman && chance(0.6),
    necklace: chance(0.45),
    wrist: pick(['watch', 'bangle', 'band', 'none']),
    beard: !woman && chance(0.35),
    freckles: self.freckles,
  }
}

// --- Materials and shapes ---

const darker = (hex, amount) => `#${new THREE.Color(hex).multiplyScalar(amount).getHexString()}`

// Unit spheres every ellipsoid scales from, finer for bigger parts: an eye's glint needs a few
// dozen faces, a head a few hundred (never disposed: merging copies them)
const spheres = new Map()
const sphere = (size) => {
  const detail = size < 0.012 ? 0 : size < 0.06 ? 1 : 2
  if (!spheres.has(detail)) {
    const geometry = new THREE.SphereGeometry(1, [8, 14, 20][detail], [6, 10, 14][detail])
    geometry.userData.shared = true
    spheres.set(detail, geometry)
  }
  return spheres.get(detail)
}

const patternCache = new Map()
/** An aloha print, hibiscus and leaves on a ground colour, as a double-sided toon material. */
const alohaMaterial = ([ground, flower, leaf]) => {
  const key = `${ground}|${flower}|${leaf}`
  if (!patternCache.has(key)) {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const context = canvas.getContext('2d')
    context.fillStyle = ground
    context.fillRect(0, 0, 128, 128)
    const random = stream(key)
    for (let k = 0; k < 7; k++) {
      const x = random() * 128
      const y = random() * 128
      // Wrap round the edges, so the print tiles without a seam
      for (const [dx, dy] of [[0, 0], [128, 0], [-128, 0], [0, 128], [0, -128]]) {
        context.fillStyle = leaf
        context.beginPath()
        context.ellipse(x + dx + 9, y + dy + 5, 9, 4, 0.6, 0, Math.PI * 2)
        context.fill()
        context.fillStyle = flower
        for (let p = 0; p < 5; p++) {
          const a = (p / 5) * Math.PI * 2
          context.beginPath()
          context.arc(x + dx + Math.cos(a) * 5, y + dy + Math.sin(a) * 5, 5, 0, Math.PI * 2)
          context.fill()
        }
        context.fillStyle = '#ffd84a'
        context.beginPath()
        context.arc(x + dx, y + dy, 2, 0, Math.PI * 2)
        context.fill()
      }
    }
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.wrapS = THREE.RepeatWrapping
    map.wrapT = THREE.RepeatWrapping
    map.repeat.set(3, 2)
    patternCache.set(key, new THREE.MeshToonMaterial({ color: '#ffffff', map, side: THREE.DoubleSide, gradientMap: gradientMap() }))
  }
  return patternCache.get(key)
}

/**
 * Merges each rigid part's own meshes by material (with one ink hull per merged mesh), so a figure
 * of a hundred-odd pieces draws in a few dozen calls. Joints stay separate groups and still move.
 */
function bake(root) {
  const groups = []
  root.traverse((node) => {
    if (!node.isMesh) groups.push(node)
  })
  for (const group of groups) {
    const buckets = new Map()
    for (const child of group.children) {
      if (!child.isMesh) continue
      const key = `${child.material.uuid}|${child.castShadow}|${child.userData.line}`
      if (!buckets.has(key)) buckets.set(key, [])
      buckets.get(key).push(child)
    }
    for (const list of buckets.values()) {
      const { material, castShadow, userData } = list[0]
      const geometries = list.map((part) => {
        part.updateMatrix()
        const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone()
        for (const name of Object.keys(geometry.attributes)) {
          if (name !== 'position' && name !== 'normal' && !(name === 'uv' && material.map)) geometry.deleteAttribute(name)
        }
        // A printed piece without its own uv (a surface patch) takes a blank one, so it still merges
        if (material.map && !geometry.attributes.uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2))
        return geometry.applyMatrix4(part.matrix)
      })
      for (const part of list) {
        group.remove(part)
        if (!part.geometry.userData.shared) part.geometry.dispose()
      }
      const merged = mergeGeometries(geometries)
      geometries.forEach((geometry) => geometry.dispose())
      const mesh = new THREE.Mesh(merged, material)
      mesh.castShadow = castShadow
      if (userData.line) mesh.add(new THREE.Mesh(merged, outline(userData.ink)))
      group.add(mesh)
    }
  }
}

// --- The figure ---

// Body measurements in metres, after the beach-goers'
const BUILD = {
  man: {
    pelvisY: 0.91, hips: [0.148, 0.12, 0.115], thighX: 0.076, thigh: [0.42, 0.084, 0.054], shin: [0.4, 0.053, 0.036], depth: 0.66,
    torso: [[0, -0.07], [0.142, -0.06], [0.138, 0.02], [0.134, 0.12], [0.14, 0.2], [0.158, 0.3], [0.174, 0.38], [0.178, 0.44], [0.152, 0.5], [0.085, 0.535], [0, 0.545]],
    shoulder: [0.186, 0.47], arm: [0.28, 0.046, 0.036], fore: [0.25, 0.035, 0.028], hand: [0.026, 0.05, 0.036], neck: 0.053, headY: 0.715, head: [0.102, 0.112, 0.104],
  },
  woman: {
    pelvisY: 0.88, hips: [0.165, 0.13, 0.12], thighX: 0.078, thigh: [0.4, 0.082, 0.05], shin: [0.385, 0.049, 0.032], depth: 0.7,
    torso: [[0, -0.07], [0.158, -0.06], [0.15, 0.02], [0.122, 0.12], [0.118, 0.16], [0.128, 0.22], [0.143, 0.3], [0.148, 0.38], [0.145, 0.44], [0.122, 0.49], [0.07, 0.52], [0, 0.53]],
    shoulder: [0.162, 0.45], arm: [0.27, 0.037, 0.029], fore: [0.235, 0.028, 0.022], hand: [0.021, 0.042, 0.03], neck: 0.044, headY: 0.69, head: [0.098, 0.11, 0.1],
  },
}

/** The torso's radius at height `y`, from its [radius, height] profile (bottom to top). */
const radiusAt = (profile, y) => {
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, y0] = profile[i]
    const [r1, y1] = profile[i + 1]
    if (y >= y0 && y <= y1) return r0 + ((r1 - r0) * (y - y0)) / (y1 - y0 || 1)
  }
  return 0
}

/**
 * A player's figure: `{ root, rig, dispose }`. `rig` holds the joints, all rotating about x unless
 * noted: `pelvis` and `torso` (sway), `head`, `flow` (hair that swings), `legs[i].thigh` and
 * `legs[i].knee`, `arms[i].arm` (x swings, z lifts out to the side) and `arms[i].elbow`. Index 0 is
 * the side at -x. `crown` sets last week's treasure champion's gold crown on top.
 */
export function buildIslander(look, { crown = false } = {}) {
  const { woman } = look
  const D = woman ? BUILD.woman : BUILD.man
  const skin = toon(look.skin)
  const shade = toon(darker(look.skin, 0.95))
  const hairMat = toon(look.hairColor)
  const white = toon('#ffffff')
  const gold = toon('#f4c95d', { emissive: '#5a3a08' })
  const ink = toon('#2a1d18')
  const aloha = look.top === 'aloha' ? alohaMaterial(look.aloha) : null
  const topMat = aloha ?? toon(look.top === 'swimsuit' ? look.swim : look.topColor)
  const sleeved = look.top === 'tee' || look.top === 'aloha'
  const bottomMat = toon(look.bottom === 'bikini' ? look.swim : look.bottomColor)

  // --- Pieces: each a mesh marked for an ink line (or not), merged by bake() at the end ---
  const add = (parent, geometry, material, { line = true, cast = true, ink: inkColor } = {}) => {
    const part = new THREE.Mesh(geometry, material)
    part.castShadow = cast
    part.userData.line = line && material.side === THREE.FrontSide
    part.userData.ink = inkColor ?? `#${material.color.getHexString()}`
    parent.add(part)
    return part
  }
  const quiet = { line: false, cast: false }
  const ellipsoid = (parent, radii, at, material, { coarse = false, ...options } = {}) => {
    const part = add(parent, sphere(coarse ? 0 : Math.max(...radii)), material, options)
    part.scale.set(...radii)
    part.position.set(...at)
    return part
  }
  // A limb narrowing from r1 at `from` to r2 at `to`, with a round cap at the far end unless `cap` is false
  const taper = (parent, from, to, r1, r2, material = skin, { cap = true, ...options } = {}) => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const dir = b.clone().sub(a)
    const part = add(parent, new THREE.CylinderGeometry(r2, r1, dir.length(), 16, 1, true), material, options)
    part.position.copy(a).add(b).multiplyScalar(0.5)
    part.quaternion.setFromUnitVectors(UP, dir.normalize())
    if (cap) ellipsoid(parent, [r2, r2, r2], to, material, quiet)
    return part
  }
  const rod = (parent, from, to, radius, material) => taper(parent, from, to, radius, radius, material, { cap: false, line: false, cast: false })
  const ring = (parent, radius, tube, at, rotation, material, scale = [1, 1, 1]) => {
    const part = add(parent, new THREE.TorusGeometry(radius, tube, 5, 20), material, quiet)
    part.position.set(...at)
    part.rotation.set(...rotation)
    part.scale.set(...scale)
    return part
  }
  const lathe = (parent, profile, depth, at, material, { segments = 32, phiStart = 0, phiLength = Math.PI * 2, ...options } = {}) => {
    const part = add(parent, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments, phiStart, phiLength), material, options)
    part.scale.z = depth
    part.position.set(...at)
    return part
  }

  const root = new THREE.Group()
  root.scale.setScalar(FIGURE_SCALE)

  // --- Pelvis: the hips and what's worn on them; the legs hang from here ---
  const pelvis = new THREE.Group()
  pelvis.position.y = D.pelvisY
  root.add(pelvis)
  const hips = D.hips
  ellipsoid(pelvis, hips, [0, 0, -0.006], skin)
  // A point on the hips' surface (a touch outside it), front (+1) or back (-1)
  const onHips = (x, y, face = 1, grow = 1.04) => face * hips[2] * grow * Math.sqrt(Math.max(0, 1 - (x / hips[0]) ** 2 - (y / hips[1]) ** 2)) - 0.006

  const shortsLength = { denim: 0.085, shorts: 0.11, board: 0.27, chino: 0.21 }[look.bottom] ?? 0
  if (shortsLength) {
    // Shorts: the hips below the waistband, a leg round each thigh (below), a band or belt
    const waist = woman ? 0.075 : 0.07
    const seat = add(pelvis, surfacePatch(hips.map((r) => r * 1.035), (x, y) => y <= waist, 48, 32), bottomMat, { line: false })
    seat.position.z = -0.006
    const across = Math.sqrt(1 - (waist / hips[1]) ** 2)
    const beltMat = look.bottom === 'chino' ? toon('#3a2a20') : bottomMat
    ring(pelvis, 1, 0.055, [0, waist, -0.006], [Math.PI / 2, 0, 0], beltMat, [hips[0] * across * 1.06, hips[2] * across * 1.06, 0.12])
    if (look.bottom === 'chino') ellipsoid(pelvis, [0.016, 0.012, 0.006], [0, waist, onHips(0, waist, 1, 1.08)], gold, quiet)
    if (look.bottom === 'denim' || look.bottom === 'shorts') ellipsoid(pelvis, [0.007, 0.007, 0.004], [0, waist - 0.012, onHips(0, waist - 0.012, 1, 1.06)], gold, quiet)
    if (look.bottom === 'denim') {
      // Back pockets, a shade lighter
      const pocket = toon(darker(look.bottomColor, 1.12))
      for (const side of [-1, 1]) {
        const part = ellipsoid(pelvis, [0.036, 0.03, 0.006], [side * 0.06, -0.02, onHips(side * 0.06, -0.02, -1, 1.05)], pocket, quiet)
        part.rotation.y = side * 0.45
      }
    }
    if (look.bottom === 'board') {
      const cord = toon('#ffffff')
      for (const side of [-1, 1]) {
        const z = onHips(side * 0.012, waist - 0.008, 1, 1.07)
        rod(pelvis, [side * 0.012, waist - 0.008, z], [side * 0.02, waist - 0.07, z + 0.008], 0.0035, cord)
      }
    }
  } else if (look.bottom === 'bikini' || look.top === 'swimsuit') {
    // Bikini bottoms (with the open shirt) or a swimsuit's legs: high-cut, narrowing to a V in front
    const suit = toon(look.swim)
    const topEdge = (ax) => (look.top === 'swimsuit' ? 0.1 : 0.04 + 0.075 * (ax / hips[0]) ** 2)
    const cut = surfacePatch(hips.map((r) => r * 1.025), (x, y, z) => {
      const ax = Math.abs(x)
      const top = topEdge(ax)
      const floor = z > 0 ? -0.15 + 0.3 * (ax / 0.115) ** 1.5 : -0.15 + 0.24 * (ax / 0.15) ** 1.7
      return y <= top && y >= Math.min(floor, top - 0.016)
    }, 80, 56)
    const briefs = add(pelvis, cut, suit, { line: false })
    briefs.position.z = -0.006
    if (look.bottom === 'bikini') {
      for (const side of [-1, 1]) {
        const x = side * 0.128
        const y = topEdge(0.128) - 0.008
        ring(pelvis, 0.011, 0.0032, [x, y, onHips(x, y, 1, 1.03)], [0, side * 0.75, 0], gold)
      }
    }
  }

  // --- Legs: thighs, knees, and what's on the feet ---
  const legs = []
  const [thighLength, thighTop, thighBottom] = D.thigh
  const [shinLength, shinTop, shinBottom] = D.shin
  for (const side of [-1, 1]) {
    const thigh = new THREE.Group()
    thigh.position.set(side * D.thighX, -0.02, 0)
    pelvis.add(thigh)
    taper(thigh, [0, 0.02, 0], [-side * 0.016, -thighLength, 0], thighTop, thighBottom)
    if (shortsLength) {
      // The shorts' leg, wider than the thigh, with a frayed hem (denim) or a turned-up cuff (chinos)
      const t = shortsLength / thighLength
      const end = [-side * 0.016 * t, -shortsLength, 0]
      const bottomRadius = (thighTop + (thighBottom - thighTop) * t) * 1.16
      taper(thigh, [0, 0.045, 0], end, thighTop * 1.15, bottomRadius, bottomMat, { cap: false })
      if (look.bottom === 'denim') ring(thigh, bottomRadius, 0.007, end, [Math.PI / 2, 0, 0], toon('#dfe9f7'))
      if (look.bottom === 'chino') ring(thigh, bottomRadius * 1.02, 0.011, [end[0], end[1] + 0.012, 0], [Math.PI / 2, 0, 0], toon(darker(look.bottomColor, 0.88)))
      if (look.bottom === 'board') rod(thigh, [side * thighTop * 1.15, 0.03, 0], [side * bottomRadius - side * 0.016 * t, -shortsLength + 0.01, 0], 0.009, toon(look.stripe))
    }
    const knee = new THREE.Group()
    knee.position.set(-side * 0.016, -thighLength, 0)
    thigh.add(knee)
    taper(knee, [0, 0, 0], [0, -shinLength, -0.008], shinTop, shinBottom)
    const footY = -shinLength - 0.025
    const shoe = toon(look.shoeColor)
    if (look.shoes === 'sneakers') {
      // Chunky sneakers: the upper, a white sole and toe cap, a collar round the ankle, a side stripe
      ellipsoid(knee, woman ? [0.044, 0.04, 0.1] : [0.05, 0.045, 0.112], [0, footY + 0.004, 0.04], shoe)
      const sole = add(knee, new THREE.CylinderGeometry(1, 1, 1, 18), white, quiet)
      sole.scale.set(woman ? 0.047 : 0.054, 0.018, woman ? 0.108 : 0.12)
      sole.position.set(0, footY - 0.032, 0.042)
      ellipsoid(knee, woman ? [0.04, 0.026, 0.036] : [0.045, 0.028, 0.04], [0, footY - 0.012, woman ? 0.11 : 0.122], white, quiet)
      ring(knee, shinBottom * 1.25, 0.008, [0, -shinLength + 0.03, -0.004], [Math.PI / 2, 0, 0], white)
      const stripeMat = toon(look.shoeColor === '#ffffff' ? look.stripe : '#ffffff')
      for (const face of [-1, 1]) ellipsoid(knee, [0.004, 0.011, 0.045], [face * (woman ? 0.043 : 0.049), footY, 0.035], stripeMat, quiet)
    } else {
      ellipsoid(knee, woman ? [0.034, 0.028, 0.085] : [0.04, 0.032, 0.1], [0, footY, 0.045], skin)
      const sole = add(knee, new THREE.CylinderGeometry(1, 1, 1, 18), shoe, quiet)
      sole.scale.set(woman ? 0.042 : 0.05, 0.012, woman ? 0.11 : 0.125)
      sole.position.set(0, footY - 0.03, 0.045)
      if (look.shoes === 'slides') {
        // A wide strap over the top of the foot
        const strap = add(knee, new THREE.TorusGeometry(woman ? 0.038 : 0.045, 0.009, 6, 16, Math.PI), shoe, { cast: false })
        strap.scale.set(1.05, 1.45, 2.4)
        strap.position.set(0, footY - 0.028, 0.06)
      } else {
        // Flip-flops: a thong between the toes, out to either side
        for (const toe of [-1, 1]) rod(knee, [0, footY - 0.005, 0.11], [toe * 0.032, footY - 0.02, 0.03], 0.004, shoe)
      }
    }
    legs.push({ side, thigh, knee })
  }

  // --- Torso: one smooth body from the hips to the shoulders, and what's worn on it ---
  const torso = new THREE.Group()
  torso.position.y = 0.06
  pelvis.add(torso)
  const profile = D.torso
  lathe(torso, profile, D.depth, [0, 0, -0.006], skin)
  // The front of the torso's surface at height y (for things that sit on it)
  const front = (y, x = 0) => {
    const r = radiusAt(profile, y)
    return D.depth * r * Math.sqrt(Math.max(0, 1 - (x / r) ** 2)) - 0.004
  }
  // A garment round the torso between two heights, open down the front by `open` radians
  const garment = (y0, y1, grow, material, { open = 0, line = true } = {}) => {
    const steps = Math.max(2, Math.ceil((y1 - y0) / 0.02))
    const points = []
    for (let k = 0; k <= steps; k++) {
      const y = y0 + ((y1 - y0) * k) / steps
      points.push([radiusAt(profile, y) * grow + 0.003, y])
    }
    return lathe(torso, points, D.depth, [0, 0, -0.006], material, { segments: 36, phiStart: open / 2, phiLength: Math.PI * 2 - open, line })
  }
  // Where the shoulders' slope reaches `x` out from the middle, coming down from the neck
  const shoulderTop = (x) => {
    for (let i = profile.length - 1; i > 0; i--) {
      const [r0, y0] = profile[i]
      const [r1, y1] = profile[i - 1]
      if (x >= r0 && x <= r1) return y0 + ((y1 - y0) * (x - r0)) / (r1 - r0 || 1)
    }
    return D.shoulder[1]
  }
  // Straps from the top of a garment at `y0`, up the chest, over the shoulders and down the back
  const strap = (x, y0, material, radius = 0.006) => {
    const top = shoulderTop(x) + radius * 0.6
    const high = (top + y0) / 2
    for (const side of [-1, 1]) {
      const path = [
        [side * x, y0, front(y0, x) + radius * 0.5],
        [side * x, high, front(high, x) + radius * 0.7],
        [side * x, top, -0.006],
        [side * x, high, -front(high, x) - 0.012 - radius * 0.7],
        [side * x, y0, -front(y0, x) - 0.012 - radius * 0.5],
      ]
      for (let k = 0; k < path.length - 1; k++) {
        rod(torso, path[k], path[k + 1], radius, material)
        ellipsoid(torso, [radius, radius, radius], path[k + 1], material, quiet)
      }
    }
  }

  if (look.top === 'tee') {
    const neck = woman ? 0.505 : 0.515
    garment(0.0, neck, woman ? 1.05 : 1.04, topMat)
    ring(torso, radiusAt(profile, neck) * 1.04, 0.009, [0, neck, -0.006], [Math.PI / 2, 0, 0], toon(look.trim), [1, D.depth, 1])
    if (!woman) {
      // A round print on the chest
      const print = toon(look.trim)
      ellipsoid(torso, [0.032, 0.032, 0.005], [0, 0.31, front(0.31) + 0.01], print, quiet)
    }
  } else if (look.top === 'tank') {
    garment(0.0, 0.42, 1.04, topMat)
    strap(0.085, 0.41, topMat, 0.014)
  } else if (look.top === 'crop') {
    garment(0.2, 0.44, 1.06, topMat)
    strap(0.07, 0.43, topMat, 0.007)
  } else if (look.top === 'swimsuit') {
    garment(-0.03, 0.31, 1.065, topMat, { line: false })
  } else if (look.top === 'aloha') {
    // An open short-sleeved shirt, its fronts falling either side of the chest
    garment(-0.06, woman ? 0.5 : 0.515, woman ? 1.12 : 1.1, topMat, { open: woman ? 1.6 : 1.35, line: false })
  }

  if (woman) {
    // The bust: covered by the top, or in a bikini's triangle cups under the open shirt
    const bustRadius = 0.058
    const covered = look.top === 'crop' || look.top === 'tee' || look.top === 'swimsuit'
    for (const side of [-1, 1]) {
      const bust = new THREE.Group()
      bust.position.set(side * 0.064, 0.305, 0.07)
      bust.rotation.y = side * 0.28
      torso.add(bust)
      ellipsoid(bust, [bustRadius, bustRadius, bustRadius], [0, 0, 0], skin, { line: false })
      const r = bustRadius * 1.07
      const keep = covered ? (x, y, z) => z > -0.45 * r : (x, y, z) => z > -0.2 * r && y > -0.72 * r && Math.abs(x) <= (0.98 * r - y) * 0.6
      add(bust, surfacePatch([r, r, r], keep, covered ? 28 : 44, covered ? 20 : 32), covered ? topMat : toon(look.swim), { line: false })
      if (!covered) {
        // The halter, from the tip of the cup up round the neck
        const tip = new THREE.Vector3(0, 0.96 * r, 0.24 * r).applyEuler(bust.rotation).add(bust.position)
        rod(torso, tip.toArray(), [side * 0.03, 0.54, -0.04], 0.0045, toon(look.swim))
      }
    }
    if (look.top === 'crop' || look.top === 'tee') ellipsoid(torso, [0.05, 0.05, 0.03], [0, 0.302, 0.086], topMat, quiet)
    if (look.top === 'swimsuit') strap(0.07, 0.34, topMat, 0.007)
    if (look.top !== 'tee' && look.top !== 'swimsuit') ellipsoid(torso, [0.006, 0.008, 0.004], [0, 0.11, front(0.11) + 0.004], shade, quiet)
  } else {
    // Pecs (under the shirt, or bare), and abs and a navel on a bare front
    const clothed = look.top === 'tee' || look.top === 'tank'
    for (const side of [-1, 1]) {
      const z = front(0.37, 0.07) - 0.01
      ellipsoid(torso, [0.074, 0.042, 0.022].map((r) => r * (clothed ? 1.1 : 1)), [side * 0.07, 0.37, z], clothed ? topMat : skin, { line: false })
    }
    if (!clothed) {
      for (let row = 0; row < 3; row++) {
        const y = 0.15 + row * 0.05
        for (const side of [-1, 1]) ellipsoid(torso, [0.021, 0.016, 0.004], [side * 0.026, y, front(y, 0.026) - 0.001], shade, { ...quiet, coarse: true })
      }
      ellipsoid(torso, [0.006, 0.008, 0.004], [0, 0.085, front(0.085) + 0.003], toon(darker(look.skin, 0.75)), quiet)
    }
  }

  // --- Arms: each hangs from a joint at the shoulder (`arm`), held a touch out (`splay`) ---
  const arms = []
  const [shoulderX, shoulderY] = D.shoulder
  const [armLength, armTop, armBottom] = D.arm
  const [foreLength, foreTop, foreBottom] = D.fore
  for (const side of [-1, 1]) {
    ellipsoid(torso, woman ? [0.05, 0.045, 0.048] : [0.064, 0.055, 0.058], [side * (shoulderX - 0.012), shoulderY + 0.005, -0.012], sleeved ? topMat : skin, { line: false })
    const arm = new THREE.Group()
    arm.position.set(side * shoulderX, shoulderY, -0.012)
    torso.add(arm)
    const splay = new THREE.Group()
    splay.rotation.z = side * 0.11
    arm.add(splay)
    taper(splay, [0, 0, 0], [0, -armLength, 0], armTop, armBottom)
    if (sleeved) {
      // Short sleeves, loose on the aloha shirt
      const loose = look.top === 'aloha' ? 1.75 : 1.35
      taper(splay, [0, 0.035, 0], [0, -(look.top === 'aloha' ? 0.15 : 0.12), 0], armTop * loose, armTop * (loose - 0.12), topMat, { cap: false })
    }
    const elbow = new THREE.Group()
    elbow.position.y = -armLength
    elbow.rotation.x = -0.2
    splay.add(elbow)
    taper(elbow, [0, 0, 0], [0, -foreLength, 0], foreTop, foreBottom)
    const handY = -foreLength - D.hand[1] * 0.75
    ellipsoid(elbow, D.hand, [0, handY, 0.004], skin)
    ellipsoid(elbow, [D.hand[0] * 0.55, D.hand[1] * 0.45, D.hand[2] * 0.6], [-side * D.hand[0] * 0.7, handY + 0.012, 0.018], skin, quiet)
    if (side === 1 && look.wrist !== 'none') {
      const band = { watch: toon('#1f2a36'), bangle: gold, band: toon(look.stripe) }[look.wrist]
      ring(elbow, foreBottom * 1.15, look.wrist === 'watch' ? 0.009 : 0.005, [0, -foreLength + 0.025, 0], [Math.PI / 2, 0, 0], band)
      if (look.wrist === 'watch') {
        const face = add(elbow, new THREE.CylinderGeometry(0.014, 0.014, 0.008, 16), toon('#dfe9f7'), quiet)
        face.rotation.z = Math.PI / 2
        face.position.set(side * (foreBottom + 0.006), -foreLength + 0.025, 0)
      }
    }
    arms.push({ side, arm, elbow })
  }

  // --- Neck, and a necklace: a puka-shell string for her, a fine gold chain for him ---
  taper(torso, [0, D.headY - 0.23, -0.012], [0, D.headY - 0.09, 0], D.neck, D.neck * 0.92)
  if (look.necklace) {
    const y = woman ? 0.5 : 0.515
    ring(torso, D.neck * 1.15, woman ? 0.0045 : 0.0028, [0, y, 0], [Math.PI / 2 - 0.35, 0, 0], woman ? toon('#fff6e0') : gold)
    ellipsoid(torso, [0.009, 0.01, 0.006], [0, y - 0.013, D.neck * 1.15 + 0.004], woman ? toon('#ff9fb0') : gold, quiet)
  }

  // --- Head: face, hair, hat ---
  const head = new THREE.Group()
  head.position.set(0, D.headY, 0.012)
  head.scale.setScalar(HEAD_SCALE)
  torso.add(head)
  const [hx, hy, hz] = D.head
  ellipsoid(head, D.head, [0, 0, 0], skin)
  // On the face's surface at (x, y)
  const face = (x, y, lift = 0) => hz * Math.sqrt(Math.max(0, 1 - (x / hx) ** 2 - (y / hy) ** 2)) + lift
  if (!woman) ellipsoid(head, [0.086, 0.06, 0.088], [0, -0.048, 0.008], skin, { line: false })
  for (const side of [-1, 1]) ellipsoid(head, [0.014, 0.026, 0.012], [side * hx * 0.98, -0.006, -0.004], skin, { line: false })
  ellipsoid(head, [0.011, 0.013, 0.012], [0, -0.012, face(0, -0.012, -0.002)], skin, quiet)

  if (look.shades === 'on') {
    for (const side of [-1, 1]) {
      const glass = ellipsoid(head, woman ? [0.032, 0.022, 0.012] : [0.036, 0.019, 0.012], [side * 0.036, 0.016, face(side * 0.036, 0.016, -0.006)], toon(look.lens), quiet)
      glass.rotation.set(0, side * 0.32, woman ? side * -0.12 : 0)
      ellipsoid(head, [0.007, 0.005, 0.003], [side * 0.03, 0.024, face(side * 0.03, 0.024, 0.006)], white, quiet)
    }
    rod(head, [-0.008, 0.018, face(0, 0.018)], [0.008, 0.018, face(0, 0.018)], 0.003, toon(look.lens))
  } else {
    // Eyes: whites, irises with a glint, lashes on hers, and brows
    const iris = toon(look.eyes)
    for (const side of [-1, 1]) {
      const x = side * 0.036
      const z = face(x, 0.012, -0.004)
      const eye = new THREE.Group()
      eye.position.set(x, 0.012, z)
      eye.rotation.y = side * 0.32
      head.add(eye)
      ellipsoid(eye, [0.017, 0.013, 0.006], [0, 0, 0], white, quiet)
      ellipsoid(eye, [0.0095, 0.011, 0.004], [0, -0.001, 0.004], iris, quiet)
      ellipsoid(eye, [0.003, 0.003, 0.002], [0.003, 0.004, 0.0075], white, quiet)
      if (woman) {
        const lash = ellipsoid(eye, [0.02, 0.0035, 0.004], [side * 0.002, 0.012, 0.002], ink, quiet)
        lash.rotation.z = side * -0.15
      }
      const brow = ellipsoid(head, [0.019, woman ? 0.0035 : 0.005, 0.005], [x, 0.042, face(x, 0.042, 0.001)], hairMat, quiet)
      brow.rotation.set(0, side * 0.3, side * -0.12)
    }
  }
  // A smile, blush or freckles on the cheeks, and a beard on some of the men
  const smile = add(head, new THREE.TorusGeometry(0.017, woman ? 0.0042 : 0.0034, 6, 14, Math.PI), toon(woman ? '#d9506f' : '#b9776a'), quiet)
  smile.rotation.z = Math.PI
  smile.position.set(0, -0.044, face(0, -0.044, look.beard ? 0.008 : -0.001))
  for (const side of [-1, 1]) {
    if (woman) ellipsoid(head, [0.016, 0.008, 0.006], [side * 0.05, -0.022, face(side * 0.05, -0.022, -0.004)], toon('#ff9fb0'), quiet)
    if (look.freckles) {
      for (let k = 0; k < 3; k++) {
        const x = side * (0.038 + k * 0.009)
        const y = -0.014 - (k % 2) * 0.007
        ellipsoid(head, [0.0028, 0.0028, 0.0015], [x, y, face(x, y, 0.0005)], toon(darker(look.skin, 0.72)), quiet)
      }
    }
  }
  if (look.beard) {
    const jaw = new THREE.Group()
    jaw.position.set(0, -0.048, 0.008)
    head.add(jaw)
    add(jaw, surfacePatch([0.086 * 1.05, 0.06 * 1.06, 0.088 * 1.05], (x, y, z) => y < -0.018 && z > -0.03, 32, 22), hairMat, { line: false })
    ellipsoid(head, [0.028, 0.007, 0.01], [0, -0.03, face(0, -0.03, 0.006)], hairMat, quiet)
  }
  if (look.earrings) {
    for (const side of [-1, 1]) ring(head, 0.013, 0.0028, [side * hx * 1.02, -0.04, -0.004], [0, Math.PI / 2, 0], gold)
  }

  // Hair; `flow` holds whatever swings as they move
  const flow = new THREE.Group()
  head.add(flow)
  const hat = look.hat
  const cap = (open, tilt) => {
    const part = add(head, new THREE.SphereGeometry(0.108, 26, 16, 0, Math.PI * 2, 0, Math.PI * open), hairMat)
    part.rotation.x = tilt
    part.position.set(0, 0.006, -0.008)
    return part
  }
  if (look.hair === 'waves') {
    cap(0.58, -0.8)
    for (const side of [-1, 1]) taper(head, [side * 0.082, 0.03, 0.02], [side * 0.09, -0.12, -0.02], 0.022, 0.014, hairMat)
    const bangs = ellipsoid(head, [0.07, 0.026, 0.045], [0.02, 0.075, 0.062], hairMat, { line: false })
    bangs.rotation.set(0.4, 0, -0.32)
    flow.position.set(0, -0.02, -0.07)
    const back = lathe(flow, [[0, -0.4], [0.03, -0.39], [0.07, -0.33], [0.092, -0.22], [0.098, -0.1], [0.096, 0], [0.07, 0.05], [0, 0.06]], 0.42, [0, 0, -0.02], hairMat)
    back.rotation.x = 0.1
  } else if (look.hair === 'ponytail') {
    cap(0.58, -0.8)
    for (const side of [-1, 1]) taper(head, [side * 0.08, 0.02, 0.03], [side * 0.086, -0.06, 0.01], 0.014, 0.008, hairMat)
    flow.position.set(0, 0.06, -0.09)
    ring(flow, 0.02, 0.008, [0, 0, 0], [Math.PI / 2 - 0.5, 0, 0], toon(look.trim))
    const tail = lathe(flow, [[0, -0.3], [0.012, -0.28], [0.026, -0.2], [0.034, -0.11], [0.032, -0.04], [0.022, 0], [0, 0.01]], 0.8, [0, -0.01, -0.03], hairMat)
    tail.rotation.x = 0.18
  } else if (look.hair === 'bob') {
    // A bob: one shell of hair to the jaw, open for the face under a straight fringe
    add(head, surfacePatch([hx * 1.13, hy * 1.1, hz * 1.13], (x, y, z) => y > -0.09 && !(z > 0.02 && y < 0.045 && Math.abs(x) < 0.08), 40, 28), hairMat)
  } else if (look.hair === 'bun') {
    cap(0.6, -0.8)
    ellipsoid(head, [0.052, 0.046, 0.052], [0, 0.105, -0.055], hairMat)
    ring(head, 0.036, 0.007, [0, 0.075, -0.05], [Math.PI / 2 + 0.6, 0, 0], toon(look.trim))
    for (const side of [-1, 1]) taper(head, [side * 0.094, 0.02, 0.022], [side * 0.098, -0.06, 0.018], 0.006, 0.004, hairMat, { line: false })
  } else if (look.hair === 'quiff') {
    cap(0.52, -0.7)
    if (hat === 'none') {
      const quiff = ellipsoid(head, [0.07, 0.034, 0.05], [0, 0.092, 0.045], hairMat)
      quiff.rotation.x = 0.35
    }
  } else if (look.hair === 'buzz') {
    add(head, surfacePatch([hx * 1.03, hy * 1.03, hz * 1.03], (x, y, z) => y > 0.02 - Math.max(0, -z) * 0.9 && !(z > 0.05 && y < 0.06), 36, 24), hairMat, { line: false })
  } else if (look.hair === 'curls') {
    cap(0.52, -0.7)
    const random = stream(`curls:${look.hairColor}:${look.skin}`)
    for (let k = 0; k < 11; k++) {
      const a = random() * Math.PI * 2
      const up = 0.35 + random() * 0.9
      const y = Math.cos(up) * 0.105
      // None low over the brow, and none where a hat sits
      if ((Math.sin(a) > 0.2 && up > 0.75) || (hat !== 'none' && y > 0.03)) continue
      ellipsoid(head, [0.03, 0.028, 0.03], [Math.sin(up) * Math.cos(a) * 0.1, y + 0.012, Math.sin(up) * Math.sin(a) * 0.1 - 0.01], hairMat, { line: false })
    }
  } else if (look.hair === 'tied') {
    cap(0.55, -0.75)
    flow.position.set(0, 0.055, -0.1)
    ellipsoid(flow, [0.038, 0.034, 0.038], [0, 0, 0], hairMat)
    ring(flow, 0.022, 0.006, [0, -0.01, 0.025], [0.4, 0, 0], toon('#3a2a20'))
  }

  // Hats
  const hatMat = toon(look.hatColor)
  let crownAt = 0.13
  if (hat === 'sunhat') {
    const straw = toon('#f1d38a')
    const sunHat = new THREE.Group()
    sunHat.position.set(0, 0.08, -0.012)
    sunHat.rotation.x = -0.22
    head.add(sunHat)
    add(sunHat, new THREE.CylinderGeometry(0.21, 0.21, 0.012, 32), straw)
    const top = add(sunHat, new THREE.CylinderGeometry(0.088, 0.102, 0.085, 24), straw)
    top.position.y = 0.045
    const ribbon = add(sunHat, new THREE.CylinderGeometry(0.104, 0.104, 0.022, 24), hatMat, quiet)
    ribbon.position.y = 0.02
    crownAt = 0.19
  } else if (hat === 'cap' || hat === 'capBack') {
    const dome = add(head, new THREE.SphereGeometry(look.hair === 'bob' ? 0.124 : 0.112, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), hatMat)
    dome.position.y = 0.02
    dome.rotation.x = -0.28
    const peak = add(head, new THREE.CylinderGeometry(0.072, 0.072, 0.01, 20), hatMat)
    peak.scale.z = 1.3
    const forward = hat === 'cap' ? 1 : -1
    peak.position.set(0, forward > 0 ? 0.058 : 0.03, forward * 0.118)
    peak.rotation.x = forward > 0 ? -0.22 : 0.2
    ellipsoid(head, [0.012, 0.007, 0.012], [0, 0.128, 0], hatMat, quiet)
    // A little white badge on the front
    if (hat === 'cap') ellipsoid(head, [0.024, 0.016, 0.005], [0, 0.088, 0.088], white, quiet)
    crownAt = 0.165
  } else if (hat === 'bucket') {
    const bucket = new THREE.Group()
    bucket.position.set(0, 0.05, 0)
    head.add(bucket)
    const top = add(bucket, new THREE.CylinderGeometry(0.098, 0.112, 0.075, 24), hatMat)
    top.position.y = 0.038
    add(bucket, new THREE.CylinderGeometry(0.112, 0.165, 0.04, 28, 1, true), toon(look.hatColor, { side: THREE.DoubleSide }), { line: false })
    ring(bucket, 0.112, 0.008, [0, 0.008, 0], [Math.PI / 2, 0, 0], toon(darker(look.hatColor, 0.8)))
    crownAt = 0.165
  }
  if (look.shades === 'up') {
    // Pushed up on top of the head
    const lens = toon(look.lens)
    for (const side of [-1, 1]) {
      const glass = ellipsoid(head, [0.032, 0.02, 0.01], [side * 0.036, 0.09, 0.06], lens, quiet)
      glass.rotation.set(-0.75, side * 0.3, 0)
    }
    rod(head, [-0.008, 0.092, 0.07], [0.008, 0.092, 0.07], 0.003, lens)
  }

  // Last week's treasure champion: a gold crown on top
  if (crown) {
    const band = new THREE.Group()
    band.position.y = crownAt
    head.add(band)
    add(band, new THREE.CylinderGeometry(0.075, 0.07, 0.04, 16, 1, true), toon('#ffd84a', { side: THREE.DoubleSide }), { line: false })
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2
      const point = add(band, new THREE.ConeGeometry(0.018, 0.05, 6), toon('#ffd84a'))
      point.position.set(Math.cos(a) * 0.07, 0.04, Math.sin(a) * 0.07)
      ellipsoid(band, [0.008, 0.008, 0.008], [Math.cos(a) * 0.073, 0.004, Math.sin(a) * 0.073], toon('#ff4f7e', { emissive: '#5a0a1a' }), quiet)
    }
  }

  bake(root)
  return {
    root,
    rig: { pelvis, torso, head, flow, legs, arms },
    dispose: () =>
      root.traverse((node) => {
        if (node.isMesh && !node.material.isShaderMaterial) node.geometry.dispose()
      }),
  }
}
