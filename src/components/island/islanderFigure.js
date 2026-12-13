/**
 * @file components/island/islanderFigure.js
 * @description The players' own figures on Hup Island, in the same toon style as the beach-goers
 * (propBuilders' beachFigure) but dressed for a day out rather than a swim, so a player never
 * reads as one of the island's own wanderers. `islanderLook(seed, gender)` picks everything from
 * a player's presence id, so everyone sees the same person, and the figure (a girl or a boy) from
 * what they chose, else from the seed too: build (adult women and men), skin, hair
 * (waves, ponytail, bob, bun; quiff, buzz, curls, tied back) and its colour, a top (crop top, tee,
 * an open aloha shirt over a bikini or a bare chest, a swimsuit, a string bikini, a tank), a tie-side
 * bikini or shorts (denim cut-offs,
 * board shorts, chinos), flip-flops, a hat (straw sun hat, cap either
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
// Fruit prints for swimwear: [ground, fruit, leaf]
const PRINTS = [
  ['#fff4e2', '#ff9a3c', '#6fbf73'],
  ['#ffffff', '#e8384f', '#3f9b5a'],
  ['#ffe3ec', '#ffcf3c', '#5fbf8a'],
  ['#1f1d24', '#ff7eb3', '#7ad3a8'],
  ['#cfefff', '#ff6f91', '#ffffff'],
]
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
export function islanderLook(seed, gender, style = null, adult = false) {
  const look = randomLook(seed, gender)
  if (!style) return look
  const chosen = parseStyle(style)
  // Nude is 18+ on both sides: someone who hasn't said they're an adult sees swimwear instead
  if (chosen.top === 'nude' && !adult) chosen.top = look.woman ? 'bikini' : 'shirtless'
  return styled(look, chosen)
}

// --- Choosing your own look ---

/**
 * What a player may choose for themselves (LookEditor), by figure where the two differ. Anything
 * not chosen stays as their seed picked it. Keys are short, as they travel with every position.
 */
export const LOOK_CHOICES = {
  skin: SKINS,
  hairColor: [...HAIR, ...DYED],
  outfit: TOPS,
  hair: { girl: ['waves', 'ponytail', 'bob', 'bun'], boy: ['quiff', 'buzz', 'curls', 'tied'] },
  // 'nude' (18+, no bottoms either) is offered only behind the look panel's 18+ switch
  top: { girl: ['crop', 'tee', 'aloha', 'swimsuit', 'bikini', 'nude'], boy: ['tee', 'tank', 'aloha', 'shirtless', 'nude'] },
  // 'tie' is the V-cut swim bottom: a tie-side bikini on a girl, plain swim briefs on a boy
  bottom: { girl: ['denim', 'shorts', 'tie'], boy: ['board', 'chino', 'tie'] },
  hat: { girl: ['none', 'sunhat', 'cap', 'bucket'], boy: ['none', 'cap', 'capBack', 'bucket'] },
}

// The style text's keys: s skin, c hair colour, o outfit colour (indexes), h hair, t top, b bottom, a hat
const STYLE_KEYS = { s: 'skin', c: 'hairColor', o: 'outfit', h: 'hair', t: 'top', b: 'bottom', a: 'hat' }
const STYLE_CODES = Object.fromEntries(Object.entries(STYLE_KEYS).map(([code, key]) => [key, code]))
/** What a style text may look like (the presence server checks the same). */
export const STYLE_PATTERN = /^([a-z]=[a-zA-Z0-9]{1,10};?){0,8}$/

/** A style text ('s=2;h=bob;…') as { skin: 2, hair: 'bob', … }; anything unknown is dropped. */
export function parseStyle(text) {
  const style = {}
  if (typeof text !== 'string' || !STYLE_PATTERN.test(text)) return style
  for (const part of text.split(';')) {
    const [code, value] = part.split('=')
    const key = STYLE_KEYS[code]
    if (!key || value === undefined) continue
    style[key] = ['skin', 'hairColor', 'outfit'].includes(key) ? Number(value) : value
  }
  return style
}

/** { skin: 2, hair: 'bob', … } as a style text; empty when nothing is chosen. */
export const styleText = (style) =>
  Object.entries(style)
    .filter(([key, value]) => STYLE_CODES[key] && value !== undefined && value !== null && value !== '')
    .map(([key, value]) => `${STYLE_CODES[key]}=${value}`)
    .join(';')

/** A random look with the player's own choices laid over it, keeping the outfit one that fits together. */
function styled(look, style) {
  const figure = look.woman ? 'girl' : 'boy'
  const allowed = (key) => LOOK_CHOICES[key][figure].includes(style[key])
  const next = { ...look }
  if (LOOK_CHOICES.skin[style.skin]) next.skin = LOOK_CHOICES.skin[style.skin]
  if (LOOK_CHOICES.hairColor[style.hairColor]) next.hairColor = LOOK_CHOICES.hairColor[style.hairColor]
  if (allowed('hair')) next.hair = style.hair
  if (allowed('top')) next.top = style.top
  if (allowed('bottom')) next.bottom = style.bottom
  // A one-piece goes with no bottoms and a bikini with its tie bottoms; anything else needs some
  if (next.top === 'swimsuit' || next.top === 'nude') next.bottom = 'none'
  else if (next.top === 'bikini') next.bottom = 'tie'
  else if (next.bottom === 'none') next.bottom = look.woman ? 'shorts' : 'board'
  if (next.bottom !== look.bottom) next.bottomColor = next.bottom === 'denim' ? DENIM[0] : look.bottom === 'denim' ? SHORTS[0] : look.bottomColor
  const outfit = LOOK_CHOICES.outfit[style.outfit]
  if (outfit) {
    // One colour for the top and the swimwear, plain rather than printed
    next.topColor = outfit
    next.swim = outfit
    next.print = null
  }
  if (allowed('hat')) {
    next.hat = style.hat
    if (next.shades === 'up' && next.hat !== 'none') next.shades = 'none'
  }
  return next
}

/** The look a seed picks by itself. */
function randomLook(seed, gender) {
  const self = selfOf(seed)
  const woman = (GENDERS.includes(gender) ? gender : self.gender) === 'girl'
  const random = stream(`islander:${seed}:${woman ? 'girl' : 'boy'}`)
  const pick = (list) => list[Math.floor(random() * list.length)]
  const chance = (p) => random() < p
  const hair = woman ? pick(['waves', 'ponytail', 'bob', 'bun']) : pick(['quiff', 'buzz', 'curls', 'tied'])
  const top = woman ? pick(['crop', 'tee', 'aloha', 'swimsuit', 'bikini']) : pick(['tee', 'tank', 'aloha', 'shirtless'])
  let bottom
  if (woman) bottom = top === 'swimsuit' ? 'none' : top === 'bikini' ? 'tie' : top === 'aloha' ? pick(['tie', 'denim']) : pick(['denim', 'shorts'])
  else bottom = pick(['board', 'chino'])
  // Swimwear comes plain or in a fruit print
  const swimwear = top === 'swimsuit' || top === 'bikini' || bottom === 'tie'
  const print = swimwear && chance(0.45) ? pick(PRINTS) : null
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
    print,
    bottom,
    bottomColor: bottom === 'denim' ? pick(DENIM) : pick(SHORTS),
    stripe: pick(TOPS),
    // Flip-flops for everyone on the island. The draw stays, so every pick after it (shoe colour,
    // hat, shades…) lands where it always did and nobody's look changes otherwise
    shoes: pick(['sneakers', 'slides', 'flipflops']) && 'flipflops',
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
// `fine` for the big shapes others cut into (the hips): coarse facets there show as a jagged seam
const sphere = (size, fine = false) => {
  const detail = fine ? 3 : size < 0.012 ? 0 : size < 0.06 ? 1 : 2
  if (!spheres.has(detail)) {
    const geometry = new THREE.SphereGeometry(1, [8, 14, 20, 40][detail], [6, 10, 14, 28][detail])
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
 * A fruit print (pairs of round fruit on a stem, a leaf each) on a ground colour, as a toon material
 * for swimwear. `repeat` sets how many times it tiles round the piece.
 */
const printMaterial = ([ground, fruit, leaf], repeat = 6) => {
  const key = `print|${ground}|${fruit}|${leaf}|${repeat}`
  if (!patternCache.has(key)) {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const context = canvas.getContext('2d')
    context.fillStyle = ground
    context.fillRect(0, 0, 128, 128)
    const random = stream(`${ground}${fruit}`)
    const shine = `#${new THREE.Color(fruit).lerp(new THREE.Color('#ffffff'), 0.55).getHexString()}`
    for (let k = 0; k < 6; k++) {
      const x = random() * 128
      const y = random() * 128
      const turn = random() * Math.PI * 2
      for (const [dx, dy] of [[0, 0], [128, 0], [-128, 0], [0, 128], [0, -128]]) {
        context.save()
        context.translate(x + dx, y + dy)
        context.rotate(turn)
        context.strokeStyle = leaf
        context.lineWidth = 1.6
        context.beginPath()
        context.moveTo(-5, 4)
        context.quadraticCurveTo(-1, -8, 1, -10)
        context.quadraticCurveTo(2, -6, 6, 4)
        context.stroke()
        context.fillStyle = leaf
        context.beginPath()
        context.ellipse(5, -10, 5, 2.4, -0.5, 0, Math.PI * 2)
        context.fill()
        for (const fx of [-5, 6]) {
          context.fillStyle = fruit
          context.beginPath()
          context.arc(fx, 6, 5.5, 0, Math.PI * 2)
          context.fill()
          context.fillStyle = shine
          context.beginPath()
          context.arc(fx - 1.8, 4, 1.6, 0, Math.PI * 2)
          context.fill()
        }
        context.restore()
      }
    }
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.wrapS = THREE.RepeatWrapping
    map.wrapT = THREE.RepeatWrapping
    map.repeat.set(repeat, Math.max(1, Math.round(repeat / 2)))
    patternCache.set(key, new THREE.MeshToonMaterial({ color: '#ffffff', map, gradientMap: gradientMap() }))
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

// Body measurements in metres, after the beach-goers'. A leg's `thighShape` and `shinShape` give its
// radius down its length ([t, r], t from 0 at the top to 1 at the bottom): a thigh full at the top
// and narrowing to the knee, a shin slimming to the ankle, with `calf` ([radii], [at]) swelling
// behind it
const BUILD = {
  // A V: broad shoulders and chest over a narrow waist and lean hips, with strong arms. The torso's
  // foot and the thighs' tops sit inside the hips, so nothing pokes out as a ledge or a seam line
  man: {
    pelvisY: 0.91, hips: [0.142, 0.122, 0.094], thighX: 0.072, thigh: [0.42, 0.084, 0.054], shin: [0.4, 0.053, 0.036], depth: 0.66,
    thighShape: [[0, 0.07], [0.12, 0.084], [0.3, 0.082], [0.6, 0.07], [0.88, 0.056], [1, 0.054]],
    shinShape: [[0, 0.054], [0.15, 0.054], [0.35, 0.052], [0.62, 0.044], [0.88, 0.036], [1, 0.035]],
    calf: [[0.046, 0.1, 0.042], [0, -0.13, -0.026]],
    torso: [[0, -0.07], [0.128, -0.06], [0.13, 0.02], [0.124, 0.12], [0.134, 0.2], [0.158, 0.3], [0.181, 0.38], [0.189, 0.44], [0.158, 0.5], [0.088, 0.535], [0, 0.545]],
    shoulder: [0.197, 0.47], arm: [0.28, 0.05, 0.037], fore: [0.25, 0.038, 0.029], hand: [0.028, 0.052, 0.038], neck: 0.057, headY: 0.715, head: [0.102, 0.112, 0.104],
  },
  // An hourglass: wide, round hips over full thighs, a narrow waist, a full bust
  woman: {
    pelvisY: 0.88, hips: [0.19, 0.135, 0.13], thighX: 0.09, thigh: [0.4, 0.094, 0.05], shin: [0.385, 0.05, 0.03], depth: 0.7,
    thighShape: [[0, 0.094], [0.2, 0.092], [0.5, 0.078], [0.82, 0.057], [1, 0.05]],
    shinShape: [[0, 0.05], [0.15, 0.05], [0.32, 0.048], [0.6, 0.04], [0.86, 0.031], [1, 0.03]],
    calf: [[0.04, 0.09, 0.036], [0, -0.13, -0.024]],
    torso: [[0, -0.07], [0.178, -0.06], [0.165, 0.02], [0.13, 0.1], [0.112, 0.15], [0.114, 0.19], [0.126, 0.24], [0.143, 0.3], [0.148, 0.38], [0.145, 0.44], [0.122, 0.49], [0.07, 0.52], [0, 0.53]],
    shoulder: [0.162, 0.45], arm: [0.27, 0.037, 0.029], fore: [0.235, 0.028, 0.022], hand: [0.021, 0.042, 0.03], neck: 0.044, headY: 0.69, head: [0.098, 0.11, 0.1],
  },
}

/** A leg's radius at `t` (0 top, 1 bottom) along its [t, r] shape. */
const shapeAt = (shape, t) => {
  for (let i = 0; i < shape.length - 1; i++) {
    const [t0, r0] = shape[i]
    const [t1, r1] = shape[i + 1]
    if (t >= t0 && t <= t1) return r0 + ((r1 - r0) * (t - t0)) / (t1 - t0 || 1)
  }
  return shape.at(-1)[1]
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
 * `legs[i].knee`, `legs[i].ankle` (the foot), `arms[i].arm` (x swings, z lifts out to the side) and
 * `arms[i].elbow`; `woman` too, for how they move. Index 0 is the side at -x. `crown` sets last
 * week's treasure champion's gold crown on top.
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
  // Swimwear for a piece of about `radius`: plain, or in its fruit print, tiled to keep the fruit one
  // size on a cup and round the hips. Its strings are plain, the print's ground colour
  const swimMat = (radius) => (look.print ? printMaterial(look.print, Math.max(1, Math.round((2 * Math.PI * radius) / 0.24))) : toon(look.swim))
  const stringMat = toon(look.print ? look.print[0] : look.swim)
  const topMat = aloha ?? (look.top === 'swimsuit' ? swimMat(0.12) : toon(look.topColor))
  const sleeved = look.top === 'tee' || look.top === 'aloha'
  const bottomMat = toon(look.bottomColor)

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
  const ellipsoid = (parent, radii, at, material, { coarse = false, fine = false, ...options } = {}) => {
    const part = add(parent, sphere(coarse ? 0 : Math.max(...radii), fine), material, options)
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
  // A limb from `from` to `to` shaped by a [t, r] profile (BUILD's thighShape, shinShape), capped round at the far end
  // `segments` round it: more on the thighs, whose tops cut into the hips and show any facets as a jagged seam
  const limb = (parent, from, to, shape, material = skin, segments = 16) => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const length = a.distanceTo(b)
    // The lathe stands on the far end and reaches back up to the near one
    const points = shape.map(([t, r]) => new THREE.Vector2(r, length * (1 - t))).reverse()
    const part = add(parent, new THREE.LatheGeometry(points, segments), material)
    part.position.copy(b)
    part.quaternion.setFromUnitVectors(UP, a.clone().sub(b).normalize())
    // A touch wider than the limb, so the next one's open end stays inside it as the joint bends,
    // and inked, so the outline runs on unbroken past the joint
    const end = shape.at(-1)[1] * 1.06
    ellipsoid(parent, [end, end, end], to, material, { cast: false })
    return part
  }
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

  // Toenails: painted on her (in her swimwear's colour, or its print's fruit), natural on him
  const nailMat = toon(woman ? (look.print ? look.print[1] : look.swim) : `#${new THREE.Color(look.skin).lerp(new THREE.Color('#fff2ee'), 0.5).getHexString()}`)
  // Each toe as [across toward the big toe, size] in the foot's width; the big toe is its own shape
  const TOES = [[-0.08, 1], [0.17, 0.92], [0.41, 0.84], [0.63, 0.74]]

  // A bare foot in a flip-flop: a heel, an instep sloping from the ankle to the ball, the ankle bones,
  // five toes (each a knuckle and a pad, with a nail) stepping back from the big toe, a foot-shaped
  // sole in two layers (a lighter footbed on a thicker base, its edges rounded), a toe post between
  // the first two toes and a strap from it over the foot to either side of the sole
  const flipFlop = (foot, side, footY, base) => {
    const [fx, fy, fz] = woman ? [0.034, 0.028, 0.085] : [0.04, 0.032, 0.1]
    const footZ = 0.045
    // Toward the big toe: the inner side of this foot
    const inner = -side
    // Where the foot stands on the footbed
    const soleTop = footY - fy * 0.78

    // The foot's body, inked as one shape. Each part is kept ([centre, radii, tilt]) so the strap can
    // find the top of the foot under it
    const body = []
    const mass = (radii, at, tilt = 0) => {
      const part = ellipsoid(foot, radii, at, skin)
      part.rotation.x = tilt
      body.push([at, radii, tilt])
      return part
    }
    // The heel, a little behind the leg; the instep, highest at the ankle and tipping forward to the
    // ball; the ball, the foot's widest, leaning toward the big toe
    mass([fx * 0.74, fy * 0.62, fz * 0.36], [0, soleTop + fy * 0.55, footZ - fz * 0.6])
    mass([fx * 0.86, fy * 0.95, fz * 0.62], [0, soleTop + fy * 0.95, footZ - fz * 0.1], 0.32)
    const ball = { x: inner * fx * 0.06, z: footZ + fz * 0.42, rx: fx, rz: fz * 0.42 }
    mass([ball.rx, fy * 0.5, ball.rz], [ball.x, soleTop + fy * 0.42, ball.z])
    // How far forward the ball reaches at `x`, where a toe starts
    const ballFront = (x) => ball.z + ball.rz * Math.sqrt(Math.max(0, 1 - ((x - ball.x) / ball.rx) ** 2))
    /** The top of the foot's body over (x, z), or null where none of it is. */
    const topAt = (x, z) => {
      let top = null
      for (const [[cx, cy, cz], [rx, ry, rz], tilt] of body) {
        const dx = x - cx
        const dz = z - cz
        const c = Math.cos(tilt)
        const s = Math.sin(tilt)
        // The line straight down through (x, z) against the tilted ellipsoid, solved for the height
        const a = (c / ry) ** 2 + (s / rz) ** 2
        const b = 2 * dz * c * s * (1 / ry ** 2 - 1 / rz ** 2)
        const k = dz ** 2 * ((s / ry) ** 2 + (c / rz) ** 2) + (dx / rx) ** 2 - 1
        const reach = b * b - 4 * a * k
        if (reach >= 0) top = Math.max(top ?? -Infinity, cy + (-b + Math.sqrt(reach)) / (2 * a))
      }
      return top
    }

    // The ankle bones, the inner one higher and further forward
    const shin = woman ? 0.03 : 0.035
    const bone = woman ? [0.007, 0.01, 0.009] : [0.008, 0.011, 0.01]
    ellipsoid(foot, bone, [inner * shin * 0.95, footY + 0.026, -0.004], skin, quiet)
    ellipsoid(foot, bone, [-inner * shin * 0.97, footY + 0.016, -0.012], skin, quiet)

    // A toe: a knuckle rising out of the ball, then a pad resting on the footbed with its nail on top
    const toe = (x, [rx, ry, rz]) => {
      const front = ballFront(x)
      ellipsoid(foot, [rx * 1.05, ry * 1.1, rz * 0.8], [x, soleTop + ry * 1.35, front - rz * 0.2], skin, quiet)
      const pad = [x, soleTop + ry * 0.98, front + rz * 0.55]
      ellipsoid(foot, [rx, ry, rz], pad, skin, quiet)
      const nail = ellipsoid(foot, [rx * 0.66, ry * 0.2, rz * 0.52], [x, pad[1] + ry * 0.84, pad[2] + rz * 0.4], nailMat, quiet)
      nail.rotation.x = 0.3
    }
    toe(inner * fx * 0.5, [fx * 0.26, fy * 0.34, fz * 0.18])
    for (const [across, size] of TOES) toe(-inner * fx * across, [fx * 0.13 * size, fy * 0.22 * size, fz * 0.12 * size])

    // The sole's outline: narrow at the heel, widest across the ball, its tip leaning to the big toe
    const half = [fx * 1.22, fz * 1.24]
    const edge = []
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2
      const u = Math.cos(a)
      const width = 0.8 + 0.2 * Math.min(1, (u + 1) / 1.3)
      edge.push(new THREE.Vector2(half[0] * Math.sin(a) * width + inner * half[0] * 0.12 * Math.max(0, u) ** 2, half[1] * u))
    }
    const shape = new THREE.Shape(edge)
    const layer = (depth, top, material) => {
      const geometry = new THREE.ExtrudeGeometry(shape, { depth, curveSegments: 1, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.0022, bevelSegments: 2 })
      const part = add(foot, geometry, material, { cast: false })
      // The outline lies along the ground, pointing forward; it extrudes downward from `top`
      part.rotation.x = Math.PI / 2
      part.position.set(0, top, footZ + 0.004)
    }
    layer(0.006, soleTop, toon(darker(look.shoeColor, 1.22)))
    layer(0.01, soleTop - 0.008, base)

    // The toe post up between the first two toes to a little plug, then the strap: back over the top
    // of the foot, hugging it, and down to the sole's sides
    const strap = toon(darker(look.shoeColor, 0.8))
    const radius = woman ? 0.0048 : 0.0056
    const postX = inner * fx * 0.225
    const postZ = footZ + fz * 0.88
    const postTop = Math.max(topAt(postX, postZ) ?? -Infinity, soleTop + fy * 0.6) + radius * 0.3
    rod(foot, [postX, soleTop, postZ], [postX, postTop, postZ], radius * 0.8, strap)
    ellipsoid(foot, [radius * 1.8, radius * 1.3, radius * 2.1], [postX, postTop, postZ], strap, quiet)
    const over = (x, z, lift, low) => new THREE.Vector3(x, (topAt(x, z) ?? low) + lift, z)
    for (const way of [-1, 1]) {
      const anchor = [way * fx * 1.08, soleTop + 0.002, footZ - fz * 0.04]
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(postX, postTop, postZ),
        over(postX * 0.5 + way * fx * 0.3, footZ + fz * 0.62, radius * 0.9, soleTop + fy * 0.6),
        over(way * fx * 0.62, footZ + fz * 0.3, radius * 0.9, soleTop + fy * 0.5),
        over(way * fx * 0.84, footZ + fz * 0.08, radius * 0.8, soleTop + fy * 0.3),
        new THREE.Vector3(...anchor),
      ])
      add(foot, new THREE.TubeGeometry(curve, 16, radius, 6, false), strap, { cast: false })
      ellipsoid(foot, [radius * 1.5, radius, radius * 1.5], anchor, strap, quiet)
    }
  }

  const root = new THREE.Group()
  root.scale.setScalar(FIGURE_SCALE)

  // --- Pelvis: the hips and what's worn on them; the legs hang from here ---
  const pelvis = new THREE.Group()
  pelvis.position.y = D.pelvisY
  root.add(pelvis)
  const hips = D.hips
  ellipsoid(pelvis, hips, [0, 0, -0.006], skin, { fine: true })
  // A point on the hips' surface (a touch outside it), front (+1) or back (-1)
  const onHips = (x, y, face = 1, grow = 1.04) => face * hips[2] * grow * Math.sqrt(Math.max(0, 1 - (x / hips[0]) ** 2 - (y / hips[1]) ** 2)) - 0.006
  // The seat: two glutes behind the hips, worn over by bottoms and swimwear like the hips; full and
  // round on her, smaller and firmer on him
  const glutes = [-1, 1].map((side) => (woman ? { side, at: [side * 0.062, -0.05, -0.052], radii: [0.105, 0.09, 0.078] } : { side, at: [side * 0.047, -0.05, -0.04], radii: [0.09, 0.082, 0.064] }))
  // His sit flush in the hips with no ink of their own, so the seat reads as one body, not stuck-on parts
  for (const { at, radii } of glutes) ellipsoid(pelvis, radii, at, skin, { line: false, fine: true })
  // A point on a glute's surface (a touch outside it)
  const onGlute = ({ at, radii }, x, y, grow = 1.05) => at[2] - radii[2] * grow * Math.sqrt(Math.max(0, 1 - ((x - at[0]) / radii[0]) ** 2 - ((y - at[1]) / radii[1]) ** 2))
  // A garment over the hips and her seat: `keep(x, y, z)` in the pelvis's frame (a distance inside its
  // edge, for a clean hem: figureGeometry's surfacePatch), each patch grown by `grow`. `material` is
  // one, or one for a piece of a given radius (swimMat)
  const seatPatch = (keep, grow, material, [across, down] = [48, 32]) => {
    const materialFor = typeof material === 'function' ? material : () => material
    const patch = (radii, at, test) => {
      const fabric = materialFor(radii[0])
      const part = add(pelvis, surfacePatch(radii.map((r) => r * grow), test, across, down, { uv: Boolean(fabric.map) }), fabric, { line: false })
      part.position.set(...at)
    }
    patch(hips, [0, 0, -0.006], keep)
    for (const { at, radii } of glutes) patch(radii, at, (x, y, z) => keep(x + at[0], y + at[1], z + at[2]))
  }

  const shortsLength = { denim: 0.085, shorts: 0.11, board: 0.27, chino: 0.21 }[look.bottom] ?? 0
  if (shortsLength) {
    // Shorts: the hips below the waistband, a leg round each thigh (below), a band or belt
    const waist = woman ? 0.075 : 0.07
    seatPatch((x, y) => waist - y, 1.035, bottomMat)
    const across = Math.sqrt(1 - (waist / hips[1]) ** 2)
    const beltMat = look.bottom === 'chino' ? toon('#3a2a20') : bottomMat
    ring(pelvis, 1, 0.055, [0, waist, -0.006], [Math.PI / 2, 0, 0], beltMat, [hips[0] * across * 1.06, hips[2] * across * 1.06, 0.12])
    if (look.bottom === 'chino') ellipsoid(pelvis, [0.016, 0.012, 0.006], [0, waist, onHips(0, waist, 1, 1.08)], gold, quiet)
    if (look.bottom === 'denim' || look.bottom === 'shorts') ellipsoid(pelvis, [0.007, 0.007, 0.004], [0, waist - 0.012, onHips(0, waist - 0.012, 1, 1.06)], gold, quiet)
    if (look.bottom === 'denim') {
      // Back pockets, a shade lighter
      const pocket = toon(darker(look.bottomColor, 1.12))
      for (const side of [-1, 1]) {
        // On her the pockets sit on the curve of each glute
        const glute = glutes.find((entry) => entry.side === side)
        const x = side * (glute ? 0.08 : 0.06)
        const y = glute ? -0.03 : -0.02
        const part = ellipsoid(pelvis, [0.036, 0.03, 0.006], [x, y, glute ? onGlute(glute, x, y) : onHips(x, y, -1, 1.05)], pocket, quiet)
        part.rotation.y = side * (glute ? 0.3 : 0.45)
      }
    }
    if (look.bottom === 'board') {
      const cord = toon('#ffffff')
      for (const side of [-1, 1]) {
        const z = onHips(side * 0.012, waist - 0.008, 1, 1.07)
        rod(pelvis, [side * 0.012, waist - 0.008, z], [side * 0.02, waist - 0.07, z + 0.008], 0.0035, cord)
      }
    }
  } else if (look.bottom === 'tie' || look.top === 'swimsuit') {
    const suit = swimMat
    // Behind: a cheeky cut, the lower curve of the seat bare, rising toward the sides
    const backFloor = (ax) => -0.15 + 0.2 * (ax / 0.17) ** 1.5
    // In front: narrowing to a V, the leg cut high over the hips
    const frontFloor = (ax) => -0.15 + 0.3 * (ax / 0.115) ** 1.5
    if (look.top === 'swimsuit') {
      seatPatch((x, y, z) => {
        const ax = Math.abs(x)
        return Math.min(0.1 - y, y - Math.min(z > 0 ? frontFloor(ax) : backFloor(ax), 0.084))
      }, 1.025, suit, [96, 64])
    } else {
      // A tie-side string bikini: a small panel in front and behind, a string round the hips
      const band = 0.03
      seatPatch((x, y, z) => {
        const ax = Math.abs(x)
        return Math.min(band - y, y - (z > 0 ? frontFloor(ax) : backFloor(ax)))
      }, 1.025, suit, [96, 64])
      const across = Math.sqrt(1 - (band / hips[1]) ** 2)
      ring(pelvis, 1, 0.03, [0, band, -0.006], [Math.PI / 2, 0, 0], stringMat, [hips[0] * across * 1.035, hips[2] * across * 1.035, 0.2])
      // A bow tied at each hip, its two ends hanging (a girl's; a boy's briefs are plain)
      for (const side of look.woman ? [-1, 1] : []) {
        const x = side * hips[0] * across * 1.035
        for (const lean of [-1, 1]) {
          const loop = ring(pelvis, 0.013, 0.0035, [x + side * 0.003, band + 0.004, -0.006 + lean * 0.013], [0, Math.PI / 2, lean * 0.7], stringMat)
          loop.scale.set(1, 0.7, 1)
          rod(pelvis, [x, band, -0.006], [x + side * 0.006, band - 0.055 - (lean + 1) * 0.008, -0.006 + lean * 0.012], 0.0032, stringMat)
        }
        ellipsoid(pelvis, [0.006, 0.006, 0.006], [x + side * 0.002, band, -0.006], stringMat, quiet)
      }
    }
  }

  // Nude (18+) on a man: simple, toon-smooth anatomy at the front of the hips, so the bare figure
  // reads as his and not as a smoothed-over doll
  if (!woman && look.top === 'nude') {
    // Clear of the tops of the thighs, which meet in front of the shallower hips
    const groinZ = Math.max(onHips(0, -0.09, 1, 1), 0.064)
    ellipsoid(pelvis, [0.034, 0.03, 0.028], [0, -0.108, groinZ - 0.018], shade, { line: false })
    taper(pelvis, [0, -0.07, groinZ - 0.004], [0, -0.132, groinZ + 0.014], 0.018, 0.016, skin, { line: false })

    // A soft, narrow crease helps the broader cheek shapes read as one joined form from behind.
    const rearReach = ([cx, cy, cz], [rx, ry, rz], x, y) => {
      const inside = 1 - ((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2
      return inside > 0 ? cz - rz * Math.sqrt(inside) : null
    }
    const rearSurface = (x, y) => {
      const surfaces = [rearReach([0, 0, -0.006], hips, x, y), ...glutes.map(({ at, radii }) => rearReach(at, radii, x, y))].filter(Number.isFinite)
      return Math.min(...surfaces) - 0.001
    }
    const crease = toon(darker(look.skin, 0.9))
    const points = Array.from({ length: 9 }, (_, i) => {
      const y = -0.015 - i * 0.012
      return new THREE.Vector3(0, y, rearSurface(0, y))
    })
    add(pelvis, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, 0.0018, 5, false), crease, quiet)
  }

  // Nude (18+) on a woman: the same simple, toon-smooth anatomy. Behind, the cleft between her glutes
  // and a fold under each, so the seat reads as two cheeks and not one blob; in front, a short cleft
  if (woman && look.top === 'nude') {
    // Soft: a shade darker than the skin and fine, so the creases read as shadows, not drawn lines
    const crease = toon(darker(look.skin, 0.84))
    const width = 0.002
    /** How far out an ellipsoid ([centre], [radii]) reaches at (x, y), front (+1) or back (-1); null off it. */
    const reach = ([cx, cy, cz], [rx, ry, rz], x, y, face) => {
      const inside = 1 - ((x - cx) / rx) ** 2 - ((y - cy) / ry) ** 2
      return inside > 0 ? cz + face * rz * Math.sqrt(inside) : null
    }
    // The back of the seat at (x, y): whichever of the hips and the glutes stands out further
    const seatBack = (x, y) => {
      let z = reach([0, 0, -0.006], hips, x, y, -1) ?? 0
      for (const { at, radii } of glutes) z = Math.min(z, reach(at, radii, x, y, -1) ?? 0)
      return new THREE.Vector3(x, y, z + width * 0.4)
    }
    const groove = (points) => add(pelvis, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length * 3, width, 6, false), crease, quiet)

    // The cleft, from the top of the glutes down to under the seat
    groove(Array.from({ length: 9 }, (_, k) => seatBack(0, -0.01 - k * 0.0145)))
    // A fold under each glute: a shallow smile from the cleft out toward the hip
    for (const { side, at: [gx, gy], radii: [rx, ry] } of glutes) {
      groove(Array.from({ length: 9 }, (_, k) => {
        const u = -0.75 + (1.35 * k) / 8
        return seatBack(gx + side * u * rx, gy - ry * 0.8 * Math.sqrt(1 - u * u))
      }))
    }

    // In front, a short cleft down between the thighs, flush on the hips: a raised mound reads as a
    // stuck-on lump under toon shading
    const seatFront = (y) => new THREE.Vector3(0, y, (reach([0, 0, -0.006], hips, 0, y, 1) ?? 0) - width * 0.4)
    groove([-0.1, -0.108, -0.116, -0.123, -0.129].map(seatFront))
  }

  // --- Legs: thighs, knees, and what's on the feet ---
  const legs = []
  const [thighLength] = D.thigh
  const [shinLength] = D.shin
  // The thigh's fullest (its top on her; a little below it on him), for the shorts' legs to clear
  const thighTop = Math.max(...D.thighShape.map(([, r]) => r))
  const shinBottom = D.shinShape.at(-1)[1]
  for (const side of [-1, 1]) {
    const thigh = new THREE.Group()
    thigh.position.set(side * D.thighX, -0.02, 0)
    pelvis.add(thigh)
    limb(thigh, [0, 0.02, 0], [-side * 0.016, -thighLength, 0], D.thighShape, skin, 40)
    if (shortsLength) {
      // The shorts' leg, wider than the thigh, with a frayed hem (denim) or a turned-up cuff (chinos)
      const t = shortsLength / thighLength
      const end = [-side * 0.016 * t, -shortsLength, 0]
      const bottomRadius = shapeAt(D.thighShape, t) * 1.16
      taper(thigh, [0, 0.045, 0], end, thighTop * 1.15, bottomRadius, bottomMat, { cap: false })
      if (look.bottom === 'denim') ring(thigh, bottomRadius, 0.007, end, [Math.PI / 2, 0, 0], toon('#dfe9f7'))
      if (look.bottom === 'chino') ring(thigh, bottomRadius * 1.02, 0.011, [end[0], end[1] + 0.012, 0], [Math.PI / 2, 0, 0], toon(darker(look.bottomColor, 0.88)))
      if (look.bottom === 'board') rod(thigh, [side * thighTop * 1.15, 0.03, 0], [side * bottomRadius - side * 0.016 * t, -shortsLength + 0.01, 0], 0.009, toon(look.stripe))
    }
    const knee = new THREE.Group()
    knee.position.set(-side * 0.016, -thighLength, 0)
    thigh.add(knee)
    limb(knee, [0, 0, 0], [0, -shinLength, -0.008], D.shinShape)
    ellipsoid(knee, D.calf[0], D.calf[1], skin)
    // The foot turns at the ankle (`foot` keeps the knee's frame inside it, so the shoes below
    // are placed as from the knee)
    const ankle = new THREE.Group()
    ankle.position.set(0, -shinLength, -0.008)
    knee.add(ankle)
    const foot = new THREE.Group()
    foot.position.set(0, shinLength, 0.008)
    ankle.add(foot)
    const footY = -shinLength - 0.025
    const shoe = toon(look.shoeColor)
    if (look.shoes === 'sneakers') {
      // Chunky sneakers: the upper, a white sole and toe cap, a collar round the ankle, a side stripe
      ellipsoid(foot, woman ? [0.044, 0.04, 0.1] : [0.05, 0.045, 0.112], [0, footY + 0.004, 0.04], shoe)
      const sole = add(foot, new THREE.CylinderGeometry(1, 1, 1, 18), white, quiet)
      sole.scale.set(woman ? 0.047 : 0.054, 0.018, woman ? 0.108 : 0.12)
      sole.position.set(0, footY - 0.032, 0.042)
      ellipsoid(foot, woman ? [0.04, 0.026, 0.036] : [0.045, 0.028, 0.04], [0, footY - 0.012, woman ? 0.11 : 0.122], white, quiet)
      ring(foot, shinBottom * 1.25, 0.008, [0, -shinLength + 0.03, -0.004], [Math.PI / 2, 0, 0], white)
      const stripeMat = toon(look.shoeColor === '#ffffff' ? look.stripe : '#ffffff')
      for (const face of [-1, 1]) ellipsoid(foot, [0.004, 0.011, 0.045], [face * (woman ? 0.043 : 0.049), footY, 0.035], stripeMat, quiet)
    } else if (look.shoes === 'slides') {
      ellipsoid(foot, woman ? [0.034, 0.028, 0.085] : [0.04, 0.032, 0.1], [0, footY, 0.045], skin)
      const sole = add(foot, new THREE.CylinderGeometry(1, 1, 1, 18), shoe, quiet)
      sole.scale.set(woman ? 0.042 : 0.05, 0.012, woman ? 0.11 : 0.125)
      sole.position.set(0, footY - 0.03, 0.045)
      // A wide strap over the top of the foot
      const strap = add(foot, new THREE.TorusGeometry(woman ? 0.038 : 0.045, 0.009, 6, 16, Math.PI), shoe, { cast: false })
      strap.scale.set(1.05, 1.45, 2.4)
      strap.position.set(0, footY - 0.028, 0.06)
    } else {
      flipFlop(foot, side, footY, shoe)
    }
    legs.push({ side, thigh, knee, ankle })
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
    // The bust: covered by the top, or in a bikini's triangle cups (the string bikini, or under the
    // open shirt), with a halter round the neck and a band round the back
    const bustRadius = 0.064
    const covered = look.top === 'crop' || look.top === 'tee' || look.top === 'swimsuit'
    // Nude (18+): the bust bare, with a nipple and no cups, strings or band
    const bare = look.top === 'nude'
    const cupMat = covered && look.top !== 'swimsuit' ? topMat : swimMat(bustRadius)
    for (const side of [-1, 1]) {
      const bust = new THREE.Group()
      bust.position.set(side * 0.066, 0.305, 0.072)
      bust.rotation.y = side * 0.28
      torso.add(bust)
      ellipsoid(bust, [bustRadius, bustRadius, bustRadius], [0, 0, 0], skin, { line: false })
      if (bare) {
        ellipsoid(bust, [0.011, 0.011, 0.005], [0, -0.004, bustRadius * 0.97], toon(darker(look.skin, 0.74)), quiet)
        ellipsoid(bust, [0.0045, 0.0045, 0.005], [0, -0.004, bustRadius * 1.02], toon(darker(look.skin, 0.66)), quiet)
        // The crease under it, round its lower curve where it meets the chest
        const under = Array.from({ length: 9 }, (_, k) => {
          const a = -Math.PI * (0.12 + (0.76 * k) / 8)
          return new THREE.Vector3(Math.cos(a) * bustRadius * 0.97, Math.sin(a) * bustRadius * 0.97, 0.016)
        })
        add(bust, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(under), 24, 0.0024, 6, false), toon(darker(look.skin, 0.8)), quiet)
        continue
      }
      const r = bustRadius * 1.07
      const keep = covered ? (x, y, z) => z + 0.45 * r : (x, y, z) => Math.min(z + 0.2 * r, y + 0.72 * r, (0.98 * r - y) * 0.6 - Math.abs(x))
      add(bust, surfacePatch([r, r, r], keep, covered ? 28 : 56, covered ? 20 : 40, { uv: Boolean(cupMat.map) }), cupMat, { line: false })
      if (!covered) {
        const tip = new THREE.Vector3(0, 0.96 * r, 0.24 * r).applyEuler(bust.rotation).add(bust.position)
        rod(torso, tip.toArray(), [side * 0.03, 0.54, -0.04], 0.0045, stringMat)
      }
    }
    if (!covered && !bare) {
      const y = 0.258
      const r = radiusAt(profile, y)
      ring(torso, 1, 0.025, [0, y, -0.006], [Math.PI / 2, 0, 0], stringMat, [r * 1.03 + 0.002, r * D.depth * 1.03 + 0.002, 0.22])
      ellipsoid(torso, [0.008, 0.008, 0.007], [0, y, -front(y) - 0.016], stringMat, quiet)
    }
    if (look.top === 'crop' || look.top === 'tee') ellipsoid(torso, [0.05, 0.05, 0.03], [0, 0.302, 0.086], topMat, quiet)
    if (look.top === 'swimsuit') strap(0.07, 0.34, topMat, 0.007)
    if (look.top !== 'tee' && look.top !== 'swimsuit') ellipsoid(torso, [0.006, 0.008, 0.004], [0, 0.11, front(0.11) + 0.004], shade, quiet)
    if (bare) {
      // Faint lines on a bare body: the spine down the middle of her back, and her collarbones
      const faint = toon(darker(look.skin, 0.86))
      const line = (points) => add(torso, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length * 3, 0.0019, 6, false), faint, quiet)
      line([0.32, 0.26, 0.2, 0.14, 0.08, 0.04].map((y) => new THREE.Vector3(0, y, -front(y) - 0.012)))
      for (const side of [-1, 1]) {
        line([[0.024, 0.462], [0.05, 0.458], [0.08, 0.464], [0.108, 0.474]].map(([x, y]) => new THREE.Vector3(side * x, y, front(y, x) + 0.001)))
      }
    }
  } else {
    // Pecs (under the shirt, or bare), and abs and a navel on a bare front
    const clothed = look.top === 'tee' || look.top === 'tank'
    const areola = toon(darker(look.skin, 0.74))
    for (const side of [-1, 1]) {
      const z = front(0.37, 0.075) - 0.01
      ellipsoid(torso, [0.082, 0.046, 0.025].map((r) => r * (clothed ? 1.1 : 1)), [side * 0.075, 0.37, z], clothed ? topMat : skin, { line: false })
      // A bare chest is a man's chest: small, flat nipples low on each pec
      if (!clothed) ellipsoid(torso, [0.0075, 0.0075, 0.003], [side * 0.078, 0.356, z + 0.023], areola, quiet)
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
    // The shoulder's cap: rounder and fuller on him, a deltoid over the top of the arm
    ellipsoid(torso, woman ? [0.05, 0.045, 0.048] : [0.07, 0.062, 0.063], [side * (shoulderX - 0.012), shoulderY + 0.003, -0.012], sleeved ? topMat : skin, { line: false })
    const arm = new THREE.Group()
    arm.position.set(side * shoulderX, shoulderY, -0.012)
    torso.add(arm)
    const splay = new THREE.Group()
    // Held out past her hips
    splay.rotation.z = side * (woman ? 0.14 : 0.11)
    arm.add(splay)
    taper(splay, [0, 0, 0], [0, -armLength, 0], armTop, armBottom)
    // His biceps: a swell down the front of the upper arm (kept inside a sleeve's hem)
    if (!woman) ellipsoid(splay, [armTop * 0.94, armLength * 0.27, armTop * 0.98], [0, -armLength * 0.47, 0.006], skin, { line: false })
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
    ellipsoid(elbow, [D.hand[0], D.hand[1] * 0.78, D.hand[2] * 0.88], [0, handY + D.hand[1] * 0.06, 0.004], skin)
    // Four gently tapered fingers extend beyond the palm, with a little space between them.
    const fingerLengths = [0.76, 1, 0.94, 0.72]
    for (let finger = 0; finger < fingerLengths.length; finger++) {
      const length = D.hand[1] * 0.55 * fingerLengths[finger]
      const x = (finger - 1.5) * D.hand[0] * 0.44
      ellipsoid(
        elbow,
        [D.hand[0] * 0.15, length, D.hand[2] * 0.2],
        [x, handY - D.hand[1] * 0.53 - length * 0.62, 0.012],
        skin,
        quiet,
      )
    }
    // A short thumb angles away from the fingers instead of forming a second palm-sized lump.
    const thumb = ellipsoid(
      elbow,
      [D.hand[0] * 0.2, D.hand[1] * 0.31, D.hand[2] * 0.22],
      [side * D.hand[0] * 0.82, handY - D.hand[1] * 0.12, 0.016],
      skin,
      quiet,
    )
    thumb.rotation.z = -side * 0.55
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

  // Last week's treasure champion: a gold crown worn at a slight tilt. A band flaring a little toward
  // its top between two rolled rims, five tall blade points each tipped with a pearl and five small
  // ones between them, a cut gem (ruby, sapphire, emerald in turn) in a bezel under each tall point,
  // and a red velvet cap inside with a gold orb on top
  if (crown) {
    const crownGold = toon('#ffd23f', { emissive: '#4a3000' })
    const crownRim = toon('#e0a92a', { emissive: '#3a2400' })
    const pearl = toon('#fff7e6')
    const gems = ['#ff2d5f', '#2f7dff', '#22c983'].map((color) => toon(color, { emissive: darker(color, 0.35), flat: true }))
    const band = new THREE.Group()
    band.position.y = crownAt
    band.rotation.set(-0.06, 0, 0.1)
    head.add(band)
    const [low, high, height] = [0.07, 0.08, 0.042]
    lathe(band, [[low, 0], [low + 0.002, height * 0.5], [high, height]], 1, [0, 0, 0], toon('#ffd23f', { side: THREE.DoubleSide, emissive: '#4a3000' }), { segments: 28, line: false, cast: false })
    ring(band, low + 0.002, 0.0065, [0, 0.002, 0], [Math.PI / 2, 0, 0], crownRim)
    ring(band, high + 0.001, 0.005, [0, height, 0], [Math.PI / 2, 0, 0], crownRim)
    // The velvet cap, rising out of the band to the orb
    ellipsoid(band, [low * 0.98, 0.045, low * 0.98], [0, height * 0.55, 0], toon('#b8203f'), { line: false })
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2
      const tall = k % 2 === 0
      // Each point stands on the top rim, leaning out with the flare, flat across like a blade
      const point = new THREE.Group()
      point.position.set(Math.sin(a) * high, height, Math.cos(a) * high)
      point.rotation.set(0, a, 0)
      band.add(point)
      const length = tall ? 0.052 : 0.026
      const blade = add(point, new THREE.ConeGeometry(tall ? 0.017 : 0.011, length, 4), crownGold)
      // A four-sided cone has its corners on x and z: squashed in z it's a blade, edge on to the sides
      blade.scale.z = 0.45
      blade.rotation.x = 0.12
      blade.position.set(0, length / 2, length * 0.06)
      if (tall) {
        ellipsoid(point, [0.0085, 0.0085, 0.0085], [0, length + 0.004, length * 0.12], pearl, { cast: false })
        // The gem in its bezel on the band below
        const setting = new THREE.Group()
        setting.position.set(Math.sin(a) * (low + 0.006), height * 0.5, Math.cos(a) * (low + 0.006))
        setting.rotation.y = a
        band.add(setting)
        ring(setting, 0.0105, 0.0026, [0, 0, 0], [0, 0, 0], crownRim)
        const gem = add(setting, new THREE.OctahedronGeometry(0.0105), gems[(k / 2) % gems.length], quiet)
        gem.scale.set(0.9, 1.15, 0.55)
      }
    }
    // The orb on top of the cap: gold, with a pearl on it
    ellipsoid(band, [0.012, 0.012, 0.012], [0, height * 0.55 + 0.045 + 0.008, 0], crownGold, { cast: false })
    ellipsoid(band, [0.006, 0.006, 0.006], [0, height * 0.55 + 0.045 + 0.023, 0], pearl, quiet)
  }

  bake(root)
  return {
    root,
    rig: { pelvis, torso, head, flow, legs, arms, woman },
    dispose: () =>
      root.traverse((node) => {
        if (node.isMesh && !node.material.isShaderMaterial) node.geometry.dispose()
      }),
  }
}
