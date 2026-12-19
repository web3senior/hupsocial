/**
 * @file components/island/islanderFigure.js
 * @description All human characters use one boy or girl rig. A look supplies
 * wardrobe choices, colours and hair independently of the underlying body.
 *
 * `buildIslander(look)` builds it in metres, standing on y = 0 and facing +Z, and returns the
 * joints to animate (`rig`). Each rigid part's meshes are merged by material once built, so a
 * crowd of players stays cheap to draw.
 */

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { outfitMaterial } from './islanderOutfit'
import { buildHead } from './islanderHead'
import { attachBody, skinMaterial } from './islanderBody'
import { buildFoot, buildHand } from './islanderExtremities'
import { trailBoot, trailHat } from './islanderTrail'
import { WARDROBE_SLOTS, findWear } from '@/config/islandWardrobe'
import { GENDERS } from './islandSocial'
import { gradientMap, outline, toon } from './toon'

const UP = new THREE.Vector3(0, 1, 0)
const FIGURE_SCALE = 1.06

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
  // Nude (and topless) is 18+ on both sides: someone who hasn't said they're an adult sees swimwear instead
  if (toplessOn(chosen.top, look.woman ? 'girl' : 'boy') && !adult) chosen.top = look.woman ? 'bikini' : 'shirtless'
  return styled(look, chosen)
}

// --- Choosing your own look ---

/**
 * What a player may choose for themselves (LookEditor). Every style is open to both bodies (the
 * figure's 'girl' is Body 2, 'boy' Body 1: a shape, not who you are); each body lists its own
 * usual picks first. Anything not chosen stays as their seed picked it. Keys are short, as they
 * travel with every position.
 */
export const LOOK_CHOICES = {
  skin: SKINS,
  hairColor: [...HAIR, ...DYED],
  // Black is chosen only, never seeded (seeds pick from TOPS, which stays as it was, so nobody's look moves)
  outfit: [...TOPS, '#18161d'],
  hair: { girl: ['waves', 'ponytail', 'sidePony', 'bob', 'bun', 'quiff', 'buzz', 'curls', 'tied'], boy: ['quiff', 'buzz', 'curls', 'tied', 'waves', 'ponytail', 'sidePony', 'bob', 'bun'] },
  // 'nude' (18+, no bottoms either) is offered only behind the look panel's 18+ switch, and so is
  // 'shirtless' on Body 2 (topless): see `toplessOn`. Aloha shirts and hats are the Closet's
  // 'cutout' is a one-piece like 'swimsuit', open at the sides of the waist and down the front
  top: { girl: ['crop', 'tee', 'tank', 'swimsuit', 'cutout', 'bikini', 'shirtless', 'nude'], boy: ['tee', 'tank', 'shirtless', 'crop', 'swimsuit', 'cutout', 'bikini', 'nude'] },
  // 'tie' is the V-cut swim bottom: a tie-side bikini on Body 2, plain swim briefs on Body 1
  bottom: { girl: ['denim', 'shorts', 'board', 'chino', 'tie'], boy: ['board', 'chino', 'denim', 'shorts', 'tie'] },
}

/** Whether a top is a one-piece swimsuit (plain or cut-out), which brings its own bottoms. */
export const onePiece = (top) => top === 'swimsuit' || top === 'cutout'

/** Whether a top bares the chest in a way only adults see: nude on either body, shirtless on Body 2. */
export const toplessOn = (top, gender) => top === 'nude' || (top === 'shirtless' && gender === 'girl')

// The style text's keys: s skin, c hair colour, o outfit colour (indexes), h hair, t top, b bottom,
// then one per wardrobe slot (config/islandWardrobe's WARDROBE_SLOTS), each an item id. 'a' was the
// free hat before hats moved to the Closet; it's the hat slot's now, so an old free hat is an item
// its wearer doesn't own and comes off. 'y' is where a tattoo goes (TATTOO_SPOTS), free to move
const STYLE_KEYS = {
  s: 'skin',
  c: 'hairColor',
  o: 'outfit',
  h: 'hair',
  t: 'top',
  b: 'bottom',
  y: 'tattooAt',
  ...Object.fromEntries(Object.entries(WARDROBE_SLOTS).map(([slot, code]) => [code, slot])),
}
const STYLE_CODES = Object.fromEntries(Object.entries(STYLE_KEYS).map(([code, key]) => [key, code]))
/** What a style text may look like (the presence server checks the same). */
export const STYLE_PATTERN = /^([a-z]=[a-zA-Z0-9]{1,10};?){0,17}$/
/** How long a style text may be (the presence server and island_looks.style allow the same). */
export const STYLE_MAX = 240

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
  if (TATTOO_SPOTS.includes(style.tattooAt)) next.tattooAt = style.tattooAt
  // A one-piece goes with no bottoms and a bikini with its tie bottoms; anything else needs some
  if (onePiece(next.top) || next.top === 'nude') next.bottom = 'none'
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
  // Wardrobe items, each in its own slot. The Closet's everyday pieces (`look`) set the figure's own
  // features, a hat or an aloha shirt; the rest are built from their colours (`wear`)
  next.wear = {}
  for (const slot of Object.keys(WARDROBE_SLOTS)) {
    const item = findWear(style[slot])
    // A boat isn't worn: Person draws it under its rower
    if (item?.slot !== slot || slot === 'boat') continue
    if (item.look) Object.assign(next, item.look)
    else next.wear[slot] = item
  }
  if (next.wear.neck) next.necklace = false
  if (next.wear.wrist) next.wrist = 'none'
  if (next.wear.face) next.shades = 'none'
  if (next.top === 'nude' && !next.wear.shoes) next.shoes = 'bare'
  return next
}

/** Only the wardrobe items of a style text, for a reset that keeps what was bought on. */
export const wornOnly = (style) => Object.fromEntries(Object.entries(style).filter(([key]) => key in WARDROBE_SLOTS || key === 'tattooAt'))

/** The look a seed picks by itself. */
function randomLook(seed, gender) {
  const self = selfOf(seed)
  const woman = (GENDERS.includes(gender) ? gender : self.gender) === 'girl'
  const random = stream(`islander:${seed}:${woman ? 'girl' : 'boy'}`)
  const pick = (list) => list[Math.floor(random() * list.length)]
  const chance = (p) => random() < p
  const hair = woman ? pick(['waves', 'ponytail', 'bob', 'bun']) : pick(['quiff', 'buzz', 'curls', 'tied'])
  // Everyone starts in the basics: a plain top and bottoms, swimwear plain, no hat, shades or
  // jewellery (those are bought in the Closet). The draws for what used to be picked here stay, so
  // every pick after them (colours, earrings, a beard) lands where it always did
  const drawn = woman ? pick(['crop', 'tee', 'aloha', 'swimsuit', 'bikini']) : pick(['tee', 'tank', 'aloha', 'shirtless'])
  const top = drawn === 'aloha' ? 'tank' : drawn
  let bottom
  if (woman) bottom = top === 'swimsuit' ? 'none' : top === 'bikini' ? 'tie' : drawn === 'aloha' ? pick(['shorts', 'denim']) : pick(['denim', 'shorts'])
  else bottom = pick(['board', 'chino'])
  const swimwear = top === 'swimsuit' || top === 'bikini' || bottom === 'tie'
  if (swimwear && chance(0.45)) pick(PRINTS)
  if (woman && (hair === 'waves' || hair === 'bob')) pick(['none', 'none', 'sunhat', 'cap', 'bucket'])
  else if (woman && hair === 'ponytail') pick(['none', 'none', 'cap'])
  else if (!woman && hair !== 'tied') pick(['none', 'none', 'cap', 'capBack', 'bucket'])
  else if (!woman) pick(['none', 'none', 'bucket'])
  if (!chance(0.4)) chance(0.4)
  return {
    woman,
    skin: self.skin,
    hair,
    hairColor: self.hairColor,
    eyes: self.eyes,
    top,
    topColor: pick(TOPS),
    trim: pick(TOPS),
    // The aloha shirt's print when one is worn (set by a Closet item; the draw keeps the picks after it)
    overshirt: pick(ALOHA) && null,
    swim: pick(SWIM),
    print: null,
    bottom,
    bottomColor: bottom === 'denim' ? pick(DENIM) : pick(SHORTS),
    stripe: pick(TOPS),
    // Flip-flops for everyone on the island. The draw stays, so every pick after it (shoe colour,
    // hat, shades…) lands where it always did and nobody's look changes otherwise
    shoes: pick(['sneakers', 'slides', 'flipflops']) && 'flipflops',
    shoeColor: pick(SHOES),
    hat: 'none',
    hatColor: pick(TOPS),
    shades: 'none',
    lens: pick(['#1d2733', '#3c2a3a', '#2a4a5a', '#5a2a3a']),
    earrings: woman && chance(0.6),
    necklace: chance(0.45) && false,
    wrist: pick(['watch', 'bangle', 'band', 'none']) && 'none',
    bandColor: null,
    beard: !woman && chance(0.35),
    freckles: self.freckles,
    wear: {},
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

// --- Marks: tattoos and hero emblems ---

/** Where a tattoo can go (the look's `tattooAt`); the first is where it goes until moved. */
export const TATTOO_SPOTS = ['arm', 'forearm', 'chest', 'back', 'neck', 'leg', 'ankle']

/** Draws one mark in `ink`, filling a `size` square canvas: Hup's own takes on each sign. */
function drawMark(context, design, ink, size) {
  const c = size / 2
  const k = size / 256
  context.fillStyle = ink
  context.strokeStyle = ink
  context.lineCap = 'round'
  context.lineJoin = 'round'
  const path = (points) => {
    context.beginPath()
    points.forEach(([x, y], i) => (i ? context.lineTo(x * k, y * k) : context.moveTo(x * k, y * k)))
    context.closePath()
  }
  if (design === 'lukso') {
    // A hexagon with rounded corners, drawn as a thick ring
    const corners = Array.from({ length: 6 }, (_, i) => [c + Math.cos(Math.PI / 6 + (i * Math.PI) / 3) * 84 * k, c + Math.sin(Math.PI / 6 + (i * Math.PI) / 3) * 84 * k])
    context.lineWidth = 36 * k
    context.beginPath()
    corners.forEach(([x, y], i) => {
      const [px, py] = corners[(i + 5) % 6]
      const [nx, ny] = corners[(i + 1) % 6]
      const into = [x + (px - x) * 0.25, y + (py - y) * 0.25]
      const out = [x + (nx - x) * 0.25, y + (ny - y) * 0.25]
      if (i) context.lineTo(...into)
      else context.moveTo(...into)
      context.quadraticCurveTo(x, y, ...out)
    })
    context.closePath()
    context.stroke()
  } else if (design === 'hup') {
    context.font = `900 ${104 * k}px "Arial Black", Arial, sans-serif`
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText('HUP', c, c + 6 * k)
    context.lineWidth = 12 * k
    context.beginPath()
    context.moveTo(44 * k, 196 * k)
    context.lineTo(212 * k, 196 * k)
    context.stroke()
  } else if (design === 'eth') {
    path([[128, 16], [204, 132], [128, 176], [52, 132]])
    context.fill()
    path([[52, 150], [128, 194], [204, 150], [128, 244]])
    context.fill()
  } else if (design === 'heart') {
    context.beginPath()
    context.moveTo(c, 214 * k)
    context.bezierCurveTo(30 * k, 150 * k, 20 * k, 70 * k, 78 * k, 56 * k)
    context.bezierCurveTo(108 * k, 48 * k, 124 * k, 66 * k, c, 86 * k)
    context.bezierCurveTo(132 * k, 66 * k, 148 * k, 48 * k, 178 * k, 56 * k)
    context.bezierCurveTo(236 * k, 70 * k, 226 * k, 150 * k, c, 214 * k)
    context.fill()
  } else if (design === 'star') {
    path(Array.from({ length: 10 }, (_, i) => {
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      const r = i % 2 ? 44 : 110
      return [128 + Math.cos(a) * r, 136 + Math.sin(a) * r]
    }))
    context.fill()
  } else if (design === 'bolt') {
    path([[150, 14], [62, 142], [118, 142], [96, 242], [194, 102], [136, 102]])
    context.fill()
  } else if (design === 'anchor') {
    context.lineWidth = 20 * k
    context.beginPath()
    context.arc(c, 44 * k, 20 * k, 0, Math.PI * 2)
    context.moveTo(c, 64 * k)
    context.lineTo(c, 222 * k)
    context.moveTo(84 * k, 96 * k)
    context.lineTo(172 * k, 96 * k)
    context.moveTo(44 * k, 150 * k)
    context.quadraticCurveTo(52 * k, 222 * k, c, 222 * k)
    context.quadraticCurveTo(204 * k, 222 * k, 212 * k, 150 * k)
    context.stroke()
    path([[28, 160], [44, 132], [62, 160]])
    context.fill()
    path([[194, 160], [212, 132], [228, 160]])
    context.fill()
  }
}

const markCache = new Map()
/**
 * A mark as a toon material: the sign in `ink` on nothing (cut out by its alpha), or on a round
 * `badge` of colour (a hero's chest emblem). Drawn slightly toward the camera so it never flickers
 * against the skin or cloth under it.
 */
export const markMaterial = (design, ink, badge = null) => {
  const key = `${design}|${ink}|${badge}`
  if (!markCache.has(key)) {
    const size = 256
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d')
    if (badge) {
      context.fillStyle = badge
      context.beginPath()
      context.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2)
      context.fill()
      context.save()
      context.translate(size * 0.2, size * 0.2)
      context.scale(0.6, 0.6)
      drawMark(context, design, ink, size)
      context.restore()
    } else {
      drawMark(context, design, ink, size)
    }
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 4
    markCache.set(key, new THREE.MeshToonMaterial({ color: '#ffffff', map, gradientMap: gradientMap(), alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }))
  }
  return markCache.get(key)
}

/**
 * A tattoo shown on its own for the Closet's picture: the mark on a round patch of skin.
 * `{ mesh, dispose }`.
 */
export function markSwatch(design, ink, skin = '#d9a07a') {
  const group = new THREE.Group()
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.17, 40), toon(skin))
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), markMaterial(design, ink))
  mark.position.z = 0.002
  group.add(disc, mark)
  return {
    mesh: group,
    dispose: () => {
      disc.geometry.dispose()
      mark.geometry.dispose()
    },
  }
}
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
 * A loose square of a fruit print, rippled like cloth laid down: how the Closet pictures a print,
 * which has no piece of its own (it goes on the whole outfit). `{ mesh, dispose }`.
 */
export function printSwatch(print) {
  const geometry = new THREE.PlaneGeometry(0.42, 0.42, 28, 28)
  const position = geometry.attributes.position
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    const y = position.getY(i)
    position.setZ(i, 0.018 * Math.sin(x * 15 + 0.6) + 0.012 * Math.cos(y * 12) + 0.03 * (x / 0.21) ** 2)
  }
  geometry.computeVertexNormals()
  const material = printMaterial(print, 2).clone()
  material.side = THREE.DoubleSide
  const mesh = new THREE.Mesh(geometry, material)
  mesh.rotation.set(-0.55, 0, 0.12)
  return {
    mesh,
    dispose: () => {
      geometry.dispose()
      material.dispose()
    },
  }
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
      const key = `${child.material.uuid}|${child.castShadow}|${child.userData.line && child.userData.ink}|${child.userData.slot}`
      if (!buckets.has(key)) buckets.set(key, [])
      buckets.get(key).push(child)
    }
    for (const list of buckets.values()) {
      const { material, castShadow, userData } = list[0]
      const geometries = list.map((part) => {
        part.updateMatrix()
        const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone()
        for (const name of Object.keys(geometry.attributes)) {
          if (name === 'color' && material.vertexColors) continue
          if (name !== 'position' && name !== 'normal' && !(name === 'uv' && (material.map || material.alphaMap))) geometry.deleteAttribute(name)
        }
        // A printed piece without its own uv (a surface patch) takes a blank one, so it still merges
        if ((material.map || material.alphaMap) && !geometry.attributes.uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2))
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
      mesh.userData.slot = userData.slot
      if (userData.line) mesh.add(new THREE.Mesh(merged, outline(userData.ink, 0.00072)))
      group.add(mesh)
    }
  }
}

// --- The figure ---

// Body measurements in metres, after the beach-goers'. A leg's `thighShape` and `shinShape` give its
// radius down its length ([t, r], t from 0 at the top to 1 at the bottom): a thigh full at the top
// and narrowing to the knee, a shin slimming to the ankle.
const BUILD = {
  // Keep the joints at their original heights. Scale the whole head including
  // its accessories together so the face reads from the follow camera.
  // A V: broad shoulders and chest over a narrow waist and lean hips, with strong arms. The torso's
  // foot and the thighs' tops sit inside the hips, so nothing pokes out as a ledge or a seam line
  man: {
    pelvisY: 0.985, thighX: 0.072, thigh: [0.46, 0.084, 0.054], shin: [0.435, 0.053, 0.036], depth: 0.66,
    thighShape: [[0, 0.07], [0.12, 0.084], [0.3, 0.082], [0.6, 0.07], [0.88, 0.056], [1, 0.054]],
    shinShape: [[0, 0.054], [0.15, 0.054], [0.35, 0.052], [0.62, 0.044], [0.88, 0.036], [1, 0.035]],
    torso: [[0, -0.07], [0.128, -0.06], [0.128, 0.02], [0.12, 0.12], [0.132, 0.2], [0.16, 0.3], [0.187, 0.38], [0.197, 0.44], [0.163, 0.5], [0.088, 0.535], [0, 0.545]],
    shoulder: [0.206, 0.47], arm: [0.295, 0.05, 0.037], fore: [0.265, 0.038, 0.029], neck: 0.057, headY: 0.72, head: [0.102, 0.112, 0.104], headScale: [1.13, 1.21, 1.16],
  },
  // An hourglass: wide, round hips over full thighs, a narrow waist, a full bust
  woman: {
    pelvisY: 0.955, thighX: 0.09, thigh: [0.44, 0.094, 0.05], shin: [0.42, 0.05, 0.03], depth: 0.7,
    thighShape: [[0, 0.094], [0.16, 0.097], [0.3, 0.095], [0.49, 0.086], [0.66, 0.071], [0.81, 0.056], [0.92, 0.051], [1, 0.05]],
    shinShape: [[0, 0.047], [0.1, 0.047], [0.23, 0.05], [0.34, 0.052], [0.46, 0.049], [0.64, 0.04], [0.86, 0.03], [1, 0.03]],
    torso: [
      [0, -0.07], [0.178, -0.06], [0.163, 0.02], [0.139, 0.06], [0.117, 0.097],
      [0.105, 0.133], [0.104, 0.174], [0.111, 0.211], [0.126, 0.258], [0.141, 0.305],
      [0.149, 0.36], [0.149, 0.41], [0.148, 0.46], [0.139, 0.485], [0.103, 0.5], [0.062, 0.515], [0, 0.53],
    ],
    shoulder: [0.162, 0.45], arm: [0.285, 0.037, 0.029], fore: [0.25, 0.028, 0.022], neck: 0.042, headY: 0.705, head: [0.098, 0.11, 0.1], headScale: [1, 1.14, 1.04],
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
 * A player's figure: `{ root, rig, height, dispose }`. `rig` holds the joints, all rotating about x unless
 * noted: `pelvis` and `torso` (sway), `head`, `flow` (hair that swings), `legs[i].thigh` and
 * `legs[i].knee`, `legs[i].ankle` (the foot), `arms[i].arm` (x swings, z lifts out to the side) and
 * `arms[i].elbow` and `arms[i].hand` (the wrist, any axis); `woman` too, for how they move. Index 0 is the side at -x. `crown` sets the all-time
 * treasure board's #1's gold crown on top.
 */
export function buildIslander(look, { crown = false } = {}) {
  const { woman } = look
  const D = woman ? BUILD.woman : BUILD.man
  // The wardrobe slot whose piece is being built now (null for the body and its basics): every part
  // carries it, so a Closet picture can show an item on its own (`userData.slot` on the merged meshes)
  let scope = null
  const skin = toon(look.skin)

  const white = toon('#ffffff')
  const gold = toon('#f4c95d', { emissive: '#5a3a08' })
  // An aloha shirt (a Closet item) goes on open over whatever top is worn
  const aloha = look.overshirt ? alohaMaterial(look.overshirt) : null
  const topMat = look.print ? printMaterial(look.print, 3) : toon(look.topColor)
  const sleeved = look.top === 'tee' || look.top === 'hero'
  const bottomMat = look.print ? printMaterial(look.print, 3) : toon(look.bottomColor)
  // Round a shorts leg, a smaller tile so the fruit stays one size
  const legMat = look.print ? printMaterial(look.print, 2) : bottomMat

  // --- Pieces: each a mesh marked for an ink line (or not), merged by bake() at the end ---
  const add = (parent, geometry, material, { line = true, cast = true, ink: inkColor } = {}) => {
    const part = new THREE.Mesh(geometry, material)
    part.userData.slot = scope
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
  const limb = (parent, from, to, shape, material = skin, { segments = 16, calf = false } = {}) => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const length = a.distanceTo(b)
    // The lathe stands on the far end and reaches back up to the near one
    const points = shape.map(([t, r]) => new THREE.Vector2(r, length * (1 - t))).reverse()
    const geometry = new THREE.LatheGeometry(points, segments)
    // Shape the calf on the shin itself so it has no visible overlap seam.
    if (calf) {
      const vertices = geometry.attributes.position
      for (let i = 0; i < vertices.count; i++) {
        const t = 1 - vertices.getY(i) / length
        const bulge = 0.35 * Math.exp(-(((t - 0.32) / 0.2) ** 2))
        const z = vertices.getZ(i)
        if (z < 0) vertices.setZ(i, z * (1 + bulge))
      }
      geometry.computeVertexNormals()
    }
    const part = add(parent, geometry, material)
    part.position.copy(b)
    part.quaternion.setFromUnitVectors(UP, a.clone().sub(b).normalize())
    // A touch wider than the limb, so the next one's open end stays inside it as the joint bends,
    // and inked, so the outline runs on unbroken past the joint
    const end = shape.at(-1)[1] * 1.015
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
  // A mark laid round a limb or the torso: part of an open cylinder of `radius` about the parent's
  // y axis, `width` and `height` in metres, centred `center` radians round from the front
  const decal = (parent, radius, y, center, width, height, material, { depth = 1, x = 0, z = 0 } = {}) => {
    const span = width / radius
    const part = add(parent, new THREE.CylinderGeometry(radius, radius, height, 12, 1, true, center - span / 2, span), material, quiet)
    part.position.set(x, y, z)
    part.scale.z = depth
    return part
  }
  // A thin gold line through points on a surface: a classic hero suit's piping
  const piping = (parent, points, material) =>
    add(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point))), points.length * 6, 0.0055, 5), material, quiet)
  // A tattoo (a Closet item) and where on the body it's worn (the look's own choice)
  const tattoo = look.wear?.tattoo ?? null
  const tattooMat = tattoo ? markMaterial(tattoo.design, tattoo.colors.ink) : null
  // Whether clothes cover a spot: the tattoo stays under them, unseen (on limbs a sleeve or shorts
  // hide it by themselves; the torso's own garments sit too close to the skin to trust that)
  const coveredAt = (spot) => {
    if (look.top === 'hero') return spot !== 'neck'
    const coat = Boolean(look.wear?.jacket) || Boolean(look.overshirt)
    if (spot === 'arm' || spot === 'forearm') return Boolean(look.wear?.jacket)
    const shirt = coat || ['tee', 'tank', 'swimsuit', 'cutout'].includes(look.top)
    if (spot === 'chest') return shirt || (look.top === 'crop' && !woman)
    if (spot === 'back') return shirt || look.top === 'crop'
    return false
  }
  const inked = (spot) => Boolean(tattoo) && (TATTOO_SPOTS.includes(look.tattooAt) ? look.tattooAt : TATTOO_SPOTS[0]) === spot && !coveredAt(spot)
  // A hero suit (a Closet item): a bodysuit with a cape, its emblem on the chest
  const hero = look.top === 'hero' ? look.hero : null
  const trimMat = hero ? toon(look.trim) : null
  const lathe = (parent, profile, depth, at, material, { segments = 32, phiStart = 0, phiLength = Math.PI * 2, ...options } = {}) => {
    const part = add(parent, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments, phiStart, phiLength), material, options)
    part.scale.z = depth
    part.position.set(...at)
    return part
  }

  // Wardrobe sneakers, after a court high-top: a cupsole in two layers (a thick midsole on a coloured
  // outsole) cut to a sneaker's outline, an upper colour-blocked like a real pair (a toe box with an
  // overlay round its base, the quarter, a heel counter), laces criss-crossing up the instep, a tongue
  // standing proud of the collar, a padded collar with a pull tab, and a sweep down each side. High-tops
  // carry the upper up round the ankle. `colors` are the item's (config/islandWardrobe)
  const sneaker = (foot, footY, kicks) => {
    const c = kicks.colors
    const k = woman ? 0.88 : 1
    const glow = kicks.glow ? { emissive: kicks.glow } : {}
    const upperMat = toon(c.upper, glow)
    const toeMat = toon(c.toe ?? c.upper, glow)
    const overlayMat = toon(c.overlay ?? c.upper, glow)
    const collarMat = toon(c.collar ?? c.overlay ?? c.upper)
    const laceMat = toon(c.lace ?? '#ffffff')
    const stripeMat = toon(c.stripe ?? '#ffffff')
    const midMat = toon(c.sole ?? '#ffffff')
    const outMat = toon(c.outsole ?? darker(c.sole ?? '#ffffff', 0.7))

    const ground = footY - 0.042
    const ankleY = footY + 0.025
    const ankleZ = -0.008
    const shaft = shinBottom * 1.34
    const zc = 0.04
    const halfLength = 0.128 * k
    const halfWidth = 0.057 * k

    // The outline: a narrow, round heel widening to the forefoot, a boxy, rounded toe
    const edge = []
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2
      const u = Math.cos(a)
      const v = Math.sin(a)
      const width = halfWidth * (0.76 + 0.24 * THREE.MathUtils.smoothstep(u, -1, 0.35))
      edge.push(new THREE.Vector2(width * Math.sign(v) * Math.abs(v) ** 0.82, halfLength * Math.sign(u) * Math.abs(u) ** 0.88))
    }
    const outlineShape = new THREE.Shape(edge)
    const layer = (top, depth, grow, material) => {
      const geometry = new THREE.ExtrudeGeometry(outlineShape, { depth, curveSegments: 1, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2 })
      const part = add(foot, geometry, material)
      // The outline lies along the ground, pointing forward; it extrudes downward from `top`
      part.rotation.x = Math.PI / 2
      part.position.set(0, top, zc)
      part.scale.set(grow, grow, 1)
      return part
    }
    layer(ground + 0.011, 0.008, 1.03, outMat)
    layer(ground + 0.032, 0.018, 1, midMat)
    const base = ground + 0.034

    // The upper's masses ([centre, radii, tilt]), kept so laces and the sweep can find its surface
    const masses = []
    const mass = (radii, at, tilt, material) => {
      const part = ellipsoid(foot, radii, at, material)
      part.rotation.x = tilt
      masses.push([at, radii, tilt])
      return part
    }
    // The quarter, sloping up from the toe to the ankle; the toe box; the heel counter
    // Keep the tilted upper inside the midsole, clear of the tread as the shoe rolls forward.
    mass([0.05 * k, 0.039, 0.098 * k], [0, base + 0.022, zc - 0.012], 0.24, upperMat)
    mass([0.049 * k, 0.032, 0.058 * k], [0, base + 0.006, zc + 0.068 * k], 0, toeMat)
    mass([0.045 * k, 0.05, 0.046 * k], [0, base + 0.03, ankleZ - 0.042 * k], 0, overlayMat)
    // The toe overlay: a band round the toe box's foot, lower and a touch wider than it
    ellipsoid(foot, [0.052 * k, 0.02, 0.062 * k], [0, base + 0.004, zc + 0.07 * k], overlayMat)

    /** Whether (x, y, z) is inside the upper. */
    const inside = (x, y, z) =>
      masses.some(([[cx, cy, cz], [rx, ry, rz], tilt]) => {
        const dy = y - cy
        const dz = z - cz
        const ly = dy * Math.cos(tilt) + dz * Math.sin(tilt)
        const lz = -dy * Math.sin(tilt) + dz * Math.cos(tilt)
        return (x / rx) ** 2 + (ly / ry) ** 2 + (lz / rz) ** 2 < 1
      })
    /** The top of the upper over (x, z). */
    const topAt = (x, z) => {
      for (let y = base + 0.14; y > base; y -= 0.001) if (inside(x, y, z)) return y
      return base
    }
    /** The outside of the upper at height y and depth z, on the `face` side. */
    const sideAt = (face, y, z) => {
      for (let x = 0.08; x > 0; x -= 0.001) if (inside(x, y, z)) return face * x
      return 0
    }

    // Laces, criss-crossing up the instep to the collar
    const span = 0.017 * k
    const rows = 5
    for (let r = 0; r < rows; r++) {
      const z0 = zc + 0.042 * k - r * 0.019 * k
      const z1 = z0 - 0.014 * k
      for (const way of [-1, 1]) {
        const from = [way * span, topAt(way * span, z0) + 0.002, z0]
        const to = [-way * span, topAt(-way * span, z1) + 0.002, z1]
        rod(foot, from, to, 0.0034, laceMat)
      }
    }

    // The sweep down each side: low along the midsole from the toe box, then kicking up the heel
    for (const face of [-1, 1]) {
      const points = [
        [base + 0.009, zc + 0.03 * k],
        [base + 0.011, zc - 0.015 * k],
        [base + 0.016, zc - 0.06 * k],
        [base + 0.032, ankleZ - 0.046 * k],
        [base + 0.056, ankleZ - 0.054 * k],
      ].map(([y, z]) => new THREE.Vector3(sideAt(face, y, z) + face * 0.002, y, z))
      add(foot, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 20, 0.0048, 6, false), stripeMat, { cast: false })
    }

    // Round the ankle: on high-tops the shaft up the shin in the overlay's colour; a padded collar on
    // top, a tongue standing out of it in front and a pull tab behind
    const collarY = kicks.high ? ankleY + 0.095 : ankleY + 0.03
    if (kicks.high) taper(foot, [0, base + 0.02, ankleZ - 0.006], [0, collarY, ankleZ - 0.004], shaft * 1.14, shaft, overlayMat, { cap: false })
    ring(foot, shaft * (kicks.high ? 1.02 : 0.96), 0.011, [0, collarY, ankleZ - 0.004], [Math.PI / 2, 0, 0], collarMat)
    // The tongue: a slim padded flap up the front of the shin, its top just over the collar
    const tongueZ = ankleZ + shaft * 0.86 + 0.004
    const tongueY = collarY - (kicks.high ? 0.022 : 0.012)
    const tongue = ellipsoid(foot, [0.019 * k, kicks.high ? 0.036 : 0.024, 0.0065], [0, tongueY, tongueZ], collarMat)
    tongue.rotation.x = 0.16
    const tag = ellipsoid(foot, [0.011 * k, 0.0045, 0.003], [0, tongueY + (kicks.high ? 0.02 : 0.012), tongueZ + 0.0062], overlayMat, quiet)
    tag.rotation.x = 0.16
    const tab = ellipsoid(foot, [0.011, 0.016, 0.006], [0, collarY + 0.004, ankleZ - shaft - 0.004], collarMat)
    tab.rotation.x = -0.2
  }

  const root = new THREE.Group()
  root.scale.setScalar(FIGURE_SCALE)

  // --- Pelvis: the hips and what's worn on them; the legs hang from here ---
  const pelvis = new THREE.Group()
  pelvis.position.y = D.pelvisY
  root.add(pelvis)
  // Only the resolved adult look gets this detail. Keep it on the pelvis so
  // the legs can move independently and no garment ever has to hide it.
  if (!woman && look.top === 'nude') {
    const detail = new THREE.Group()
    detail.name = 'Adult male detail'
    pelvis.add(detail)
    ellipsoid(detail, [0.032, 0.032, 0.029], [0, -0.096, 0.078], toon(darker(look.skin, 0.86)), { line: false })
    const profile = [
      [0, -0.088], [0.011, -0.085], [0.016, -0.079], [0.017, -0.071],
      [0.016, -0.064], [0.017, -0.043], [0.02, -0.018], [0.024, 0], [0, 0.015],
    ]
    const part = lathe(detail, profile, 1, [0, -0.045, 0.089], skin, { line: false, segments: 18 })
    part.rotation.x = -0.31
  }
  const shortsLength = { denim: 0.117, shorts: 0.144, board: 0.27, chino: 0.21 }[look.bottom] ?? 0
  if (shortsLength) {
    // The waistband overlaps the moving torso. A single fabric surface
    // replaces the hidden hips and joins the two articulated shorts legs.
    const waist = woman ? 0.091 : 0.083
    const width = woman ? 0.166 : 0.158
    const seat = woman ? 0.208 : 0.171
    const depth = woman ? 0.67 : 0.69
    const profile = [[0, -0.084], [seat * 0.68, -0.069], [seat * 0.91, -0.042], [seat, -0.012], [seat, 0.013], [width, waist], [width * 0.64, waist - 0.016]]
    const shorts = lathe(pelvis, profile, depth, [0, 0, -0.006], bottomMat, { segments: 36 })
    // Continue the fabric's vertical grain as it turns under the leg
    // panels, softening the lighting transition across moving joints.
    const normals = shorts.geometry.attributes.normal
    const n = new THREE.Vector3()
    for (let i = 0; i < normals.count; i++) {
      n.fromBufferAttribute(normals, i)
      if (n.y >= 0) continue
      n.y *= 0.09
      n.normalize()
      normals.setXYZ(i, n.x, n.y, n.z)
    }
    if (!hero) {
      const belt = toon(look.bottom === 'chino' ? '#543837' : darker(look.bottomColor, 0.76))
      lathe(pelvis, [[radiusAt(profile, waist - 0.026) + 0.003, waist - 0.026], [width + 0.003, waist], [width * 0.64, waist - 0.014]], depth, [0, 0, -0.006], belt, { ...quiet, segments: 36 })
      if (look.bottom === 'board') {
        // White drawcords run over the fabric from a single knot.
        for (const side of [-1, 1]) {
          const points = [0.038, 0.015, -0.02, -0.04].map((y, i) => new THREE.Vector3(side * (0.008 + i * 0.005), y, depth * radiusAt(profile, y)))
          add(pelvis, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 9, 0.0035, 6), white, quiet)
        }
        ellipsoid(pelvis, [0.014, 0.009, 0.008], [0, 0.038, depth * radiusAt(profile, 0.038)], white, quiet)
      } else {
        ellipsoid(pelvis, [0.009, 0.009, 0.005], [0, waist - 0.014, (width + 0.008) * depth - 0.006], gold, quiet)
        for (const side of [-1, 1]) {
          const seam = [0, 0.35, 0.65, 1].map(t => {
            const angle = side * (0.53 + 0.67 * t)
            const y = waist - 0.023 - 0.06 * Math.sin(t * Math.PI / 2)
            const r = radiusAt(profile, y) + 0.002
            return new THREE.Vector3(r * Math.sin(angle), y, r * depth * Math.cos(angle) - 0.006)
          })
          add(pelvis, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seam), 12, 0.0037, 5), belt, quiet)
        }
      }
      if (look.bottom === 'denim') {
        const pocket = toon(darker(look.bottomColor, 1.26))
        for (const side of [-1, 1]) {
          decal(pelvis, seat + 0.002, 0, Math.PI + side * 0.49, 0.089, 0.056, pocket, { depth, z: -0.006 })
        }
      }
    }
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

    if (hero) {
      scope = 'jacket'
      limb(thigh, [0, 0.02, 0], [-side * 0.016, -thighLength, 0], D.thighShape.map(([t, r]) => [t, r * 1.04 + 0.002]), topMat, { segments: 40 })
      // Classic: gold piping down the outside of the leg
      if (hero.classic) piping(thigh, [0.12, 0.35, 0.6, 0.85, 1].map((t) => [-side * 0.016 * t + side * (shapeAt(D.thighShape, t) * 1.04 + 0.004), 0.02 - (thighLength + 0.02) * t, 0]), trimMat)
      scope = null
    }
    if (side === -1 && inked('leg')) {
      scope = 'tattoo'
      const t = 0.6
      decal(thigh, shapeAt(D.thighShape, t) * 1.03 + 0.002, -thighLength * t, -Math.PI / 2, 0.12, 0.13, tattooMat, { x: -side * 0.016 * t })
      scope = null
    }
    if (shortsLength) {
      const t = shortsLength / thighLength
      const end = [-side * 0.016 * t, -shortsLength, 0]
      const radius = shapeAt(D.thighShape, t) * (woman ? 1.21 : 1.19)
      const top = thighTop * (woman ? 1.2 : 1.14)
      taper(thigh, [0, 0.014, 0], end, top, radius, legMat, { cap: false })
      // Round the top into the waistband so a raised knee never exposes
      // the open edge of the moving fabric panel.
      ellipsoid(thigh, [top, top * 0.62, top], [0, 0.01, 0], legMat, quiet)
      if (!hero) {
        const board = look.bottom === 'board'
        const trim = toon(board ? look.stripe : darker(look.bottomColor, 1.4))
        const cuff = radius + 0.003
        lathe(thigh, [[radius * 0.88, 0], [cuff, 0], [cuff + 0.001, 0.018]], 1, end, trim, quiet)
        if (board) {
          rod(thigh, [side * top, 0.012, 0], [side * radius + end[0], end[1] + 0.012, 0], 0.008, trim)
          ring(thigh, cuff, 0.004, [end[0], end[1] + 0.031, 0], [Math.PI / 2, 0, 0], trim)
        }
      }
    }
    const knee = new THREE.Group()
    knee.position.set(-side * 0.016, -thighLength, 0)
    thigh.add(knee)

    if (hero) {
      // Tights down the shin, and a boot's shaft in the trim over its lower part
      scope = 'jacket'
      limb(knee, [0, 0, 0], [0, -shinLength, -0.008], D.shinShape.map(([t, r]) => [t, r * 1.05 + 0.002]), topMat, { calf: true })
      const from = 0.6
      const shaftTop = shapeAt(D.shinShape, from) * 1.16 + 0.004
      limb(knee, [0, -shinLength * from, -0.008 * from], [0, -shinLength, -0.008], [[0, shaftTop], [1, shapeAt(D.shinShape, 1) * 1.2 + 0.004]], hero.classic ? topMat : trimMat)
      if (hero.classic) {
        // The piping on down to the boot, and the boot's gold top: a band dipping to a V at the front
        piping(knee, [0, 0.2, 0.4, from].map((t) => [side * (shapeAt(D.shinShape, t) * 1.05 + 0.004), -shinLength * t, -0.008 * t]), trimMat)
        ring(knee, shaftTop, 0.007, [0, -shinLength * from, -0.008 * from], [Math.PI / 2, 0, 0], trimMat)
        const notch = add(knee, new THREE.ConeGeometry(0.022, 0.04, 3), trimMat, quiet)
        notch.rotation.set(0, Math.PI, Math.PI)
        notch.scale.z = 0.35
        notch.position.set(0, -shinLength * from - 0.018, shaftTop + 0.002 - 0.008 * from)
      }
      scope = null
    }
    if (side === -1 && inked('ankle')) {
      scope = 'tattoo'
      const t = 0.8
      decal(knee, shapeAt(D.shinShape, t) * 1.06 + 0.002, -shinLength * t, -Math.PI / 2, 0.07, 0.075, tattooMat, { z: -0.008 * t })
      scope = null
    }
    // Measure the shoe in ankle space before attaching it to the leg.
    // Closed shoes are modelled in the knee's frame.
    const ankle = new THREE.Group()
    const foot = new THREE.Group()
    const ankleHeight = D.pelvisY + thigh.position.y - thighLength - shinLength
    const footY = -shinLength - 0.025
    const shoe = toon(look.shoeColor)
    const kicks = look.wear?.shoes
    const western = kicks?.id === 'trailBoots'
    if (kicks) {
      scope = 'shoes'
      if (western) trailBoot(knee, foot, side, shinLength, ankleHeight, look, add)
      else sneaker(foot, footY, kicks)
      scope = null
    } else if (look.shoes === 'sneakers') {
      // Chunky sneakers: the upper, a white sole and toe cap, a collar round the ankle, a side stripe
      ellipsoid(foot, woman ? [0.044, 0.04, 0.1] : [0.05, 0.045, 0.112], [0, footY + 0.004, 0.04], shoe)
      const sole = add(foot, new THREE.CylinderGeometry(1, 1, 1, 18), white, quiet)
      sole.scale.set(woman ? 0.047 : 0.054, 0.018, woman ? 0.108 : 0.12)
      sole.position.set(0, footY - 0.032, 0.042)
      ellipsoid(foot, woman ? [0.04, 0.026, 0.036] : [0.045, 0.028, 0.04], [0, footY - 0.012, woman ? 0.11 : 0.122], white, quiet)
      ring(foot, shinBottom * 1.25, 0.008, [0, -shinLength + 0.03, -0.004], [Math.PI / 2, 0, 0], white)
      const stripeMat = toon(look.shoeColor === '#ffffff' ? look.stripe : '#ffffff')
      for (const face of [-1, 1]) ellipsoid(foot, [0.004, 0.011, 0.045], [face * (woman ? 0.043 : 0.049), footY, 0.035], stripeMat, quiet)
    } else if (look.shoes === 'boots') {
      // A hero's boot: the foot in the trim colour on a darker sole
      if (hero) scope = 'jacket'
      ellipsoid(foot, woman ? [0.042, 0.04, 0.1] : [0.05, 0.045, 0.112], [0, footY + 0.006, 0.04], shoe)
      const sole = add(foot, new THREE.CylinderGeometry(1, 1, 1, 18), toon(darker(look.shoeColor, 0.6)), quiet)
      sole.scale.set(woman ? 0.045 : 0.053, 0.014, woman ? 0.106 : 0.118)
      sole.position.set(0, footY - 0.03, 0.042)
      scope = null
    } else {
      buildFoot(foot, side, ankleHeight, look, add)
    }
    if (!western && (kicks || look.shoes === 'sneakers' || look.shoes === 'boots')) {
      if (!kicks) foot.scale.set(1.09, 1, 1.16)
      foot.position.set(0, shinLength, 0.008 * foot.scale.z)
    }
    const sole = new THREE.Box3().setFromObject(foot, true)
    foot.position.y -= sole.min.y + ankleHeight
    sole.min.y = sole.max.y = -ankleHeight
    ankle.add(foot)
    ankle.position.set(0, -shinLength, -0.008)
    knee.add(ankle)
    legs.push({ side, thigh, knee, ankle, sole })
  }

  // --- Torso: one smooth body from the hips to the shoulders, and what's worn on it ---
  const torso = new THREE.Group()
  torso.position.y = 0.06
  pelvis.add(torso)
  const profile = D.torso
  // The front of the torso's surface at height y (for things that sit on it)
  const front = (y, x = 0) => {
    const r = radiusAt(profile, y)
    return D.depth * r * Math.sqrt(Math.max(0, 1 - (x / r) ** 2)) - 0.004
  }
  // A garment round the torso between two heights, open down the front by `open` radians.
  const garment = (y0, y1, grow, material, { open = 0, line = true } = {}) => {
    const steps = Math.max(2, Math.ceil((y1 - y0) / 0.02))
    const points = []
    for (let k = 0; k <= steps; k++) {
      const y = y0 + ((y1 - y0) * k) / steps
      // Leave space for the hips and the layer underneath a jacket. Use the
      // same seam profile on its body and trim so the bands stay connected.
      const hip = 1 - THREE.MathUtils.smoothstep(y, 0, 0.145)
      const ease = open ? 0.009 + hip * (woman ? 0.025 : 0.029) : 0
      const r = radiusAt(profile, open ? Math.max(-0.035, y) : y)
      points.push([r * grow + 0.003 + ease, y])
    }
    const panel = lathe(torso, points, D.depth, [0, 0, -0.006], material, { segments: 36, phiStart: open / 2, phiLength: Math.PI * 2 - open, line })
    if (open) {
      const vertices = panel.geometry.attributes.position
      for (let i = 0; i < vertices.count; i++) {
        const y = vertices.getY(i)
        const z = vertices.getZ(i)
        const fullness = Math.exp(-(((y - (woman ? 0.3 : 0.37)) / 0.115) ** 2))
        const lift = 0.012 + (woman ? 0.086 : 0.023) * fullness
        vertices.setZ(i, z + lift * THREE.MathUtils.smoothstep(z, 0, 0.07) / D.depth)
      }
      panel.geometry.computeVertexNormals()
    }
    return panel
  }
  // LUKSO's mark as a pendant: a hexagon with rounded corners round a hexagonal hole, upright,
  // facing out, about 4 cm across
  const luksoMark = (parent, material) => {
    const hexagon = (radius, round) => {
      const shape = new THREE.Shape()
      const corners = Array.from({ length: 6 }, (_, k) => {
        const a = Math.PI / 6 + (k * Math.PI) / 3
        return new THREE.Vector2(Math.cos(a) * radius, Math.sin(a) * radius)
      })
      corners.forEach((corner, k) => {
        const before = corners[(k + 5) % 6]
        const after = corners[(k + 1) % 6]
        const into = corner.clone().lerp(before, round)
        const out = corner.clone().lerp(after, round)
        if (k === 0) shape.moveTo(into.x, into.y)
        else shape.lineTo(into.x, into.y)
        shape.quadraticCurveTo(corner.x, corner.y, out.x, out.y)
      })
      shape.closePath()
      return shape
    }
    const outer = hexagon(0.021, 0.28)
    outer.holes.push(hexagon(0.0095, 0.18))
    const ring = add(parent, new THREE.ExtrudeGeometry(outer, { depth: 0.005, bevelEnabled: true, bevelThickness: 0.0016, bevelSize: 0.0014, bevelSegments: 2, curveSegments: 6 }), material, quiet)
    ring.position.z = -0.0025
  }
  // Ethereum's mark as a pendant: a tall four-sided point over a short one, a gold band between
  // them where the two halves meet, about 5 cm tall
  const ethMark = (parent, material, trim) => {
    const width = 0.017
    const top = add(parent, new THREE.ConeGeometry(width, 0.034, 4), material, quiet)
    top.position.y = 0.012
    const band = add(parent, new THREE.CylinderGeometry(width * 1.04, width * 1.04, 0.0035, 4), trim, quiet)
    band.position.y = -0.0055
    const bottom = add(parent, new THREE.ConeGeometry(width, 0.02, 4), material, quiet)
    bottom.rotation.x = Math.PI
    bottom.position.y = -0.0175
    parent.scale.z *= 0.55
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
  if (look.top === 'tee') {
    // Let the shirt drape from the shoulders across the whole front, with
    // extra room at the waist so the hem still overlaps a tilted pelvis.
    const neck = woman ? 0.505 : 0.523
    const hem = -0.022
    const fabric = []
    const widthAt = (y) => {
      const ease = 1 - THREE.MathUtils.smoothstep(y, 0.13, 0.29)
      const width = radiusAt(profile, y) * 1.06 + 0.007 + ease * (woman ? 0.02 : 0.011)
      if (!shortsLength) return width
      return THREE.MathUtils.lerp(woman ? 0.14 : 0.119, width, THREE.MathUtils.smoothstep(y, 0.012, 0.106))
    }
    const drape = (y) => (woman ? 0.064 : 0.021) * Math.exp(-(((y - (woman ? 0.3 : 0.37)) / 0.106) ** 2))
    for (let k = 0; k <= 32; k++) {
      const y = THREE.MathUtils.lerp(hem, neck, k / 32)
      fabric.push([widthAt(y), y])
    }
    const shirt = lathe(torso, fabric, D.depth, [0, 0, -0.006], topMat, { segments: 36 })
    const vertices = shirt.geometry.attributes.position
    for (let i = 0; i < vertices.count; i++) {
      const z = vertices.getZ(i)
      const y = vertices.getY(i)
      if (z > 0) vertices.setZ(i, z + drape(y) * z / (widthAt(y) * D.depth))
    }
    shirt.geometry.computeVertexNormals()
    const trim = toon(look.trim)
    const edge = (y, material, tube) => ring(torso, widthAt(y), tube, [0, y, -0.006], [Math.PI / 2, 0, 0], material, [1, D.depth, 1])
    if (!shortsLength) edge(hem, topMat, 0.006)
    edge(neck, trim, 0.009)

    // A little sunset over two waves on the plain tee. Project the design
    // onto the fabric so it stays flush even when seen from the side.
    if (!look.print && !aloha && !look.wear?.jacket) {
      const y0 = woman ? 0.332 : 0.36
      const motif = (geometry, material) => {
        const points = geometry.attributes.position
        for (let i = 0; i < points.count; i++) {
          const x = points.getX(i)
          const y = points.getY(i) + y0
          const r = widthAt(y)
          points.setXYZ(i, x, y, (r * D.depth + drape(y)) * Math.sqrt(1 - (x / r) ** 2) - 0.003)
        }
        geometry.computeVertexNormals()
        add(torso, geometry, material, quiet)
      }
      const sea = toon(new THREE.Color(look.topColor).getHSL({}).l > 0.75 ? '#334661' : '#fffae8')
      motif(new THREE.CircleGeometry(0.046, 22, 0, Math.PI), toon('#ffbc4c'))
      for (let i = 0; i < 2; i++) {
        const wave = new THREE.PlaneGeometry(i ? 0.089 : 0.123, 0.01, 20, 1)
        const points = wave.attributes.position
        for (let j = 0; j < points.count; j++) {
          points.setY(j, points.getY(j) - 0.014 - 0.02 * i + 0.005 * Math.sin(points.getX(j) * 88))
        }
        motif(wave, sea)
      }
    }
  } else if (hero) {
    // A hero's bodysuit: closed to the neck with a collar in its trim, the emblem on the chest and a
    // cape from the shoulders to the knees (its sleeves, tights and boots go on with the limbs)
    scope = 'jacket'
    const neck = woman ? 0.5 : 0.515
    garment(-0.07, neck, 1.05, topMat)
    ring(torso, radiusAt(profile, neck) * 1.05, 0.01, [0, neck, -0.006], [Math.PI / 2, 0, 0], trimMat, [1, D.depth, 1])
    const emblemY = woman ? 0.43 : 0.36
    const emblem = (woman ? 0.1 : 0.13) * (hero.classic ? 1.2 : 1)
    // Out past the widest of the chest it spans, so none of it sinks under the suit
    const emblemOut = Math.max(...[-0.5, 0, 0.5].map((t) => radiusAt(profile, emblemY + t * emblem)))
    decal(torso, emblemOut * 1.05 + (woman ? 0.006 : 0.016), emblemY, 0, emblem, emblem, markMaterial(hero.emblem, hero.ink, look.trim), { depth: D.depth, z: -0.006 })
    const capeTop = D.shoulder[1] + 0.01
    const capeLength = woman ? 0.92 : 0.98
    const cape = add(torso, new THREE.CylinderGeometry(woman ? 0.17 : 0.2, 0.34, capeLength, 28, 4, true, Math.PI - 1.2, 2.4), toon(hero.cape, { side: THREE.DoubleSide }))
    cape.position.set(0, capeTop - capeLength / 2, -0.03)
    cape.scale.z = 0.72
    // The belt: a band in the trim round the suit's waist, and on a classic suit a gold V buckle
    const beltY = woman ? 0.015 : 0.01
    garment(beltY - 0.016, beltY + 0.016, 1.09, trimMat)
    if (hero.classic) {
      const buckle = add(torso, new THREE.ConeGeometry(woman ? 0.03 : 0.036, woman ? 0.04 : 0.048, 3), trimMat, quiet)
      buckle.rotation.set(0, Math.PI, Math.PI)
      buckle.scale.z = 0.3
      buckle.position.set(0, beltY - 0.006, D.depth * (radiusAt(profile, beltY) * 1.09 + 0.003) - 0.006 + 0.004)
    }
    if (hero.capeMark) {
      // A big mark across the back of the cape, laid on its slope so it lies flat on the cloth
      const markY = capeTop - capeLength * 0.32
      const size = woman ? 0.2 : 0.24
      const capeRadius = (y) => (woman ? 0.17 : 0.2) + ((0.34 - (woman ? 0.17 : 0.2)) * (capeTop - y)) / capeLength + 0.004
      const span = size / capeRadius(markY)
      const mark = add(torso, new THREE.CylinderGeometry(capeRadius(markY + size / 2), capeRadius(markY - size / 2), size, 16, 1, true, Math.PI - span / 2, span), markMaterial(hero.capeMark, hero.capeInk), quiet)
      mark.position.set(0, markY, -0.03)
      mark.scale.z = 0.72
    }
    if (hero.classic) {
      // Piping from each shoulder down round the chest to the belt, on the suit's surface (on her,
      // from under the bust)
      const onSuit = (x, y) => D.depth * (radiusAt(profile, y) * 1.05 + 0.003) * Math.sqrt(Math.max(0, 1 - (x / (radiusAt(profile, y) * 1.05)) ** 2)) - 0.006 + 0.003
      for (const side of [-1, 1]) {
        const path = (woman ? [[0.115, 0.32], [0.1, 0.24], [0.08, 0.16], [0.06, 0.1]] : [[0.15, 0.48], [0.155, 0.4], [0.13, 0.3], [0.1, 0.2], [0.07, 0.11]]).map(([x, y]) => [side * x, y, onSuit(x, y)])
        piping(torso, path, trimMat)
      }
    }
    scope = null
  }
  if (aloha) {
    // An open short-sleeved shirt over the top, its fronts falling either side of the chest
    scope = 'jacket'
    garment(-0.06, woman ? 0.5 : 0.515, woman ? 1.12 : 1.1, aloha, { open: woman ? 1.6 : 1.35, line: false })
    scope = null
  }

  // A wardrobe jacket over whatever top is on: open down the front, a band at the hem and a collar
  // in its trim colour; its long sleeves go on with the arms below
  const jacket = look.wear?.jacket ?? null
  const jacketMats = jacket ? { body: toon(jacket.colors.body), sleeve: toon(jacket.colors.sleeve), trim: toon(jacket.colors.trim) } : null
  if (jacket) {
    scope = 'jacket'
    const neckY = woman ? 0.5 : 0.515
    const grow = woman ? 1.17 : 1.15
    const open = woman ? 1.6 : 1.05
    garment(-0.07, neckY, grow, jacketMats.body, { open, line: false })
    garment(-0.075, -0.035, grow + 0.025, jacketMats.trim, { open, line: false })
    garment(neckY - 0.035, neckY + 0.012, grow + 0.05, jacketMats.trim, { open: open + 0.25, line: false })
    scope = null
  }

  // --- Arms: each hangs from a joint at the shoulder (`arm`), held a touch out (`splay`) ---
  const arms = []
  const [shoulderX, shoulderY] = D.shoulder
  const [armLength, armTop, armBottom] = D.arm
  const [foreLength, foreTop, foreBottom] = D.fore
  for (const side of [-1, 1]) {
    // The shoulder's cap: rounder and fuller on him, a deltoid over the top of the arm
    const capRadii = woman ? [0.052, 0.047, 0.048] : [0.07, 0.062, 0.063]
    if (jacket || aloha) scope = 'jacket'
    if (jacket || aloha || sleeved) {
      ellipsoid(torso, jacket ? capRadii.map((r) => r * 1.14) : capRadii, [side * (shoulderX - 0.012), shoulderY + 0.003, -0.012], jacket ? jacketMats.sleeve : aloha ?? (sleeved ? topMat : skin), { line: false })
    }
    if (hero?.classic) {
      // A classic hero suit's gold stud on top of each shoulder, where the cape fastens
      scope = 'jacket'
      ellipsoid(torso, woman ? [0.03, 0.018, 0.03] : [0.04, 0.022, 0.04], [side * (shoulderX - 0.02), shoulderY + capRadii[1] * 0.8, 0.004], trimMat)
    }
    scope = null
    const arm = new THREE.Group()
    arm.position.set(side * shoulderX, shoulderY, -0.012)
    torso.add(arm)
    const splay = new THREE.Group()
    // Held out past her hips
    splay.rotation.z = side * (woman ? 0.14 : 0.11)
    arm.add(splay)

    if (side === -1 && inked('arm')) {
      scope = 'tattoo'
      decal(splay, (armTop + armBottom) / 2 * 1.06 + 0.002, -armLength * 0.6, -Math.PI / 2, 0.09, 0.1, tattooMat)
      scope = null
    }
    if (jacket || aloha) scope = 'jacket'
    if (jacket) {
      // The jacket's long sleeve, roomy over the arm (any short sleeve under it stays hidden)
      const r = armTop * 1.45
      lathe(splay, [[armBottom * 1.5, -armLength], [r, -0.035], [r, 0], [r * 0.9, r * 0.45], [r * 0.62, r * 0.78], [0, r]], 1, [0, 0, 0], jacketMats.sleeve, { segments: 20 })
    } else if (hero) {
      // The suit's sleeve, close down the whole arm
      scope = 'jacket'
      taper(splay, [0, 0.035, 0], [0, -armLength - 0.01, 0], armTop * 1.16, armBottom * 1.22, topMat, { cap: false })
    } else if (aloha || sleeved) {
      const r = armTop * (aloha ? 1.61 : 1.32)
      const length = aloha ? 0.154 : 0.129
      // Roll the shoulder smoothly over the joint instead of leaving an
      // open cylinder above the arm when the elbow lifts.
      lathe(splay, [[r * 0.93, -length], [r, -0.038], [r, 0], [r * 0.92, r * 0.4], [r * 0.63, r * 0.77], [0, r]], 1, [0, 0, 0], aloha ?? topMat, { segments: 20 })
      if (!aloha) {
        lathe(splay, [[r * 0.73, 0], [r * 0.99, 0], [r, 0.017]], 1, [0, -length, 0], toon(look.trim), { segments: 20, ...quiet })
      }
    }
    scope = null
    const elbow = new THREE.Group()
    elbow.position.y = -armLength
    elbow.rotation.x = -0.2
    splay.add(elbow)

    if (side === -1 && inked('forearm')) {
      scope = 'tattoo'
      decal(elbow, (foreTop * 0.55 + foreBottom * 0.45) * 1.08 + 0.002, -foreLength * 0.45, -Math.PI / 2, 0.065, 0.075, tattooMat)
      scope = null
    }
    if (hero) {
      // On down the forearm to a cuff in the suit's trim
      scope = 'jacket'
      ellipsoid(elbow, [armBottom * 1.24, armBottom * 1.24, armBottom * 1.24], [0, 0, 0], topMat, { line: false })
      // On a classic suit it runs on into the glove, so no wrist shows between them
      taper(elbow, [0, 0, 0], [0, -foreLength + (hero.classic ? 0 : 0.03), 0], foreTop * 1.16, foreBottom * 1.16, topMat, { cap: Boolean(hero.classic) })
      ring(elbow, foreBottom * 1.18, 0.012, [0, -foreLength + 0.035, 0], [Math.PI / 2, 0, 0], trimMat)
      scope = null
    }
    if (jacket) {
      scope = 'jacket'
      // On down the forearm to a ribbed cuff above the wrist, the elbow rounded so it never shows a gap
      ellipsoid(elbow, [armBottom * 1.5, armBottom * 1.5, armBottom * 1.5], [0, 0, 0], jacketMats.sleeve, { line: false })
      taper(elbow, [0, 0, 0], [0, -foreLength + 0.05, 0], foreTop * 1.5, foreBottom * 1.55, jacketMats.sleeve, { cap: false })
      ring(elbow, foreBottom * 1.55, 0.009, [0, -foreLength + 0.05, 0], [Math.PI / 2, 0, 0], jacketMats.trim)
      scope = null
    }
    // The wrist stays free for poses and held items.
    const hand = new THREE.Group()
    hand.position.y = -foreLength
    elbow.add(hand)
    // A classic hero suit's gloves are the suit's own
    buildHand(hand, side, look, add, hero?.classic ? topMat : null)
    const wristItem = look.wear?.wrist
    scope = 'wrist'
    if (side === 1 && wristItem) {
      const at = -foreLength + 0.022
      const band = toon(wristItem.colors.band, wristItem.id === 'goldWatch' ? { emissive: '#5a3a08' } : {})
      if (wristItem.id === 'beads') {
        // A string of round beads, every other one in the second colour
        const accent = toon(wristItem.colors.face)
        const reach = foreBottom * 1.25
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2
          ellipsoid(elbow, [0.0062, 0.0062, 0.0062], [Math.cos(a) * reach, at, Math.sin(a) * reach], k % 2 ? accent : band, quiet)
        }
      } else {
        // A chunky watch: a gold link band, a bezel and a dark face on the outside of the wrist
        ring(elbow, foreBottom * 1.18, 0.011, [0, at, 0], [Math.PI / 2, 0, 0], band)
        const bezel = add(elbow, new THREE.CylinderGeometry(0.019, 0.019, 0.009, 20), band, quiet)
        bezel.rotation.z = Math.PI / 2
        bezel.position.set(side * (foreBottom + 0.008), at, 0)
        const dial = add(elbow, new THREE.CylinderGeometry(0.015, 0.015, 0.004, 20), toon(wristItem.colors.face), quiet)
        dial.rotation.z = Math.PI / 2
        dial.position.set(side * (foreBottom + 0.0125), at, 0)
      }
    } else if (side === 1 && look.wrist !== 'none') {
      const band = { watch: toon('#1f2a36'), bangle: gold, band: toon(look.bandColor ?? look.stripe) }[look.wrist]
      ring(elbow, foreBottom * 1.15, look.wrist === 'watch' ? 0.009 : 0.005, [0, -foreLength + 0.025, 0], [Math.PI / 2, 0, 0], band)
      if (look.wrist === 'watch') {
        const face = add(elbow, new THREE.CylinderGeometry(0.014, 0.014, 0.008, 16), toon('#dfe9f7'), quiet)
        face.rotation.z = Math.PI / 2
        face.position.set(side * (foreBottom + 0.006), -foreLength + 0.025, 0)
      }
    }
    scope = null
    arms.push({ side, arm, elbow, hand })
  }

  // --- On the back: a backpack or a pair of wings from the wardrobe ---
  const backItem = look.wear?.back
  scope = 'back'
  // The back of the torso's surface at height y, a little outside it (and outside a jacket)
  const back = (y, x = 0) => -front(y, x) - (jacket ? 0.03 : 0.014)
  if (backItem?.id === 'backpack') {
    const body = toon(backItem.colors.body)
    const strapMat = toon(backItem.colors.strap)
    const packZ = back(0.3) - 0.055
    ellipsoid(torso, [0.11, 0.135, 0.06], [0, 0.3, packZ], body)
    ellipsoid(torso, [0.075, 0.05, 0.025], [0, 0.22, packZ - 0.055], toon(backItem.colors.pocket))
    ellipsoid(torso, [0.06, 0.018, 0.03], [0, 0.44, packZ + 0.005], strapMat, quiet)
    // A strap from the top of the pack over each shoulder and down the front, ending above her bust
    const x = woman ? 0.085 : 0.08
    const low = woman ? 0.39 : 0.24
    for (const side of [-1, 1]) {
      const path = [
        [side * x * 0.8, 0.42, back(0.42, x * 0.8) - 0.01],
        [side * x, shoulderTop(x) + 0.008 + (jacket ? 0.012 : 0), -0.006],
        [side * x, (shoulderTop(x) + low) / 2, front((shoulderTop(x) + low) / 2, x) + (jacket ? 0.03 : 0.012)],
        [side * x, low, front(low, x) + (jacket ? 0.03 : 0.012)],
      ]
      for (let k = 0; k < path.length - 1; k++) {
        rod(torso, path[k], path[k + 1], 0.009, strapMat)
        ellipsoid(torso, [0.009, 0.009, 0.009], path[k + 1], strapMat, quiet)
      }
    }
  } else if (backItem?.id === 'wings') {
    // Two feathered wings from between the shoulder blades, swept back and fanned out and up
    const feather = toon(backItem.colors.body, { emissive: backItem.glow })
    const tip = toon(backItem.colors.pocket, { emissive: backItem.glow })
    for (const side of [-1, 1]) {
      const wing = new THREE.Group()
      wing.position.set(side * 0.05, 0.4, back(0.4) - 0.02)
      wing.rotation.y = side * 0.4
      torso.add(wing)
      // A shoulder of soft down, then seven long feathers fanned from up beside the head to out and down
      ellipsoid(wing, [0.06, 0.05, 0.02], [side * 0.04, 0.02, 0], feather)
      for (let k = 0; k < 7; k++) {
        const fan = new THREE.Group()
        fan.rotation.z = -side * (0.35 + k * 0.27)
        wing.add(fan)
        const length = 0.27 - k * 0.018
        ellipsoid(fan, [0.042, length, 0.013], [0, length * 0.95, -k * 0.005], k === 0 ? tip : feather)
      }
    }
  }

  scope = null

  // --- Neck, and a necklace: a wardrobe one, or the Closet's charm necklace ---

  if (tattoo) {
    scope = 'tattoo'
    if (inked('chest')) {
      // Under the collarbone, above his pecs and above any top of hers: out past the widest of the
      // chest it spans, like a hero's emblem, so none of it sinks in
      const y = woman ? 0.47 : 0.45
      const size = woman ? 0.08 : 0.1
      const out = Math.max(...[-0.5, 0, 0.5].map((t) => radiusAt(profile, y + t * size)))
      decal(torso, out * 1.02 + 0.006, y, -0.5, size, size, tattooMat, { depth: D.depth, z: -0.006 })
    } else if (inked('back')) {
      decal(torso, radiusAt(profile, 0.37) * 1.01 + 0.003, 0.37, Math.PI, 0.17, 0.17, tattooMat, { depth: D.depth, z: -0.006 })
    } else if (inked('neck')) {
      decal(torso, D.neck * 1.04 + 0.002, D.headY - 0.16, -Math.PI / 2, 0.07, 0.07, tattooMat, { z: -0.007 })
    }
    scope = null
  }
  const neckItem = look.wear?.neck
  scope = 'neck'
  if (neckItem) {
    // A wardrobe necklace lies along the top of the shoulders behind the neck and drapes down onto
    // the chest in front, over whatever top is on: a curve that follows the torso's surface
    const drop = woman ? 0.06 : 0.07
    const reachX = D.neck * 1.65
    const lineAt = (a) => {
      const x = Math.sin(a) * reachX
      const c = Math.cos(a)
      let y = shoulderTop(Math.abs(x)) + 0.004
      if (c > 0) y -= drop * c ** 2
      let z = c * (c > 0 ? reachX : D.neck * 1.05 + 0.004)
      if (c > 0) z = Math.max(z, front(y, x) * 1.07 + 0.007)
      return new THREE.Vector3(x, y, z)
    }
    const curve = new THREE.CatmullRomCurve3(Array.from({ length: 24 }, (_, k) => lineAt((k / 24) * Math.PI * 2)), true)
    const chainMat = toon(neckItem.colors.chain, neckItem.id === 'chain' || neckItem.id === 'ethChain' ? { emissive: '#5a3a08' } : {})
    if (neckItem.id === 'pearls') {
      for (const point of curve.getSpacedPoints(26).slice(0, 26)) ellipsoid(torso, [0.0075, 0.0075, 0.0075], point.toArray(), chainMat, quiet)
    } else {
      add(torso, new THREE.TubeGeometry(curve, 72, neckItem.id === 'chain' ? 0.0065 : 0.0028, 6, true), chainMat, quiet)
      // What hangs from it at the front: a gold medallion, or a pink crystal on a short drop
      const low = lineAt(0)
      if (neckItem.id === 'luksoChain' || neckItem.id === 'ethChain') {
        // A network's mark on a short drop: LUKSO's rounded hexagon ring, or Ethereum's diamond
        const markY = low.y - 0.042
        const markZ = Math.max(low.z, front(markY) * 1.07 + 0.014)
        rod(torso, low.toArray(), [0, markY + 0.02, markZ], 0.0022, chainMat)
        const mark = new THREE.Group()
        mark.position.set(0, markY, markZ)
        mark.rotation.x = -0.12
        mark.scale.setScalar(1.3)
        torso.add(mark)
        if (neckItem.id === 'luksoChain') luksoMark(mark, toon(neckItem.colors.charm, { emissive: neckItem.glow }))
        else ethMark(mark, toon(neckItem.colors.charm, { flat: true }), chainMat)
      } else if (neckItem.id === 'chain') {
        const medallion = add(torso, new THREE.CylinderGeometry(0.02, 0.02, 0.006, 20), chainMat, quiet)
        medallion.rotation.x = Math.PI / 2
        medallion.position.set(0, low.y - 0.022, Math.max(low.z, front(low.y - 0.022) * 1.07 + 0.01))
      } else {
        const gemY = low.y - 0.03
        const gemZ = Math.max(low.z, front(gemY) * 1.07 + 0.012)
        rod(torso, low.toArray(), [0, gemY + 0.016, gemZ], 0.002, chainMat)
        const gem = add(torso, new THREE.OctahedronGeometry(0.018), toon(neckItem.colors.charm, { ...(neckItem.glow ? { emissive: neckItem.glow } : {}), flat: true }), quiet)
        gem.scale.set(0.8, 1.3, 0.55)
        gem.position.set(0, gemY, gemZ)
      }
    }
  } else if (look.necklace) {
    const y = woman ? 0.5 : 0.515
    // The Closet's charm necklace: a gold chain sitting low round the neck, a pink charm at the front
    ring(torso, D.neck * 1.22, 0.0042, [0, y - 0.004, 0], [Math.PI / 2 - 0.42, 0, 0], gold)
    const charm = ellipsoid(torso, [0.013, 0.015, 0.008], [0, y - 0.034, D.neck * 1.22 + 0.012], toon('#ff7eb3', { emissive: '#3a0a1e' }), quiet)
    charm.rotation.x = -0.25
  }
  scope = null

  // --- Head: face, hair, hat ---
  const head = new THREE.Group()
  head.position.set(0, D.headY - (woman ? 0.015 : 0), 0.012)
  // Keep the entire portrait, hair and fitted accessories in one frame.
  head.scale.set(...D.headScale)
  torso.add(head)
  const [hx, hy, hz] = D.head
  const { face, eyes, lids, flow } = buildHead(head, look, D.head, add, crown)
  const glasses = look.wear?.face ?? null

  scope = 'face'
  if (look.shades === 'on') {
    for (const side of [-1, 1]) {
      const glass = ellipsoid(head, woman ? [0.032, 0.022, 0.012] : [0.036, 0.019, 0.012], [side * 0.036, 0.016, face(side * 0.036, 0.016, -0.006)], toon(look.lens), quiet)
      glass.rotation.set(0, side * 0.32, woman ? side * -0.12 : 0)
      ellipsoid(head, [0.007, 0.005, 0.003], [side * 0.03, 0.024, face(side * 0.03, 0.024, 0.006)], white, quiet)
    }
    rod(head, [-0.008, 0.018, face(0, 0.018)], [0.008, 0.018, face(0, 0.018)], 0.003, toon(look.lens))
  } else if (glasses && !glasses.clear) {
    const lensMat = toon(glasses.colors.lens, glasses.glow ? { emissive: glasses.glow } : {})
    const frameMat = toon(glasses.colors.frame)
    if (glasses.id === 'visor') {
      // One wraparound shield across both eyes, rimmed top and bottom
      const reach = hz * 1.12
      const shield = add(head, new THREE.CylinderGeometry(reach, reach, 0.036, 28, 1, true, -1.05, 2.1), lensMat, { cast: false })
      shield.scale.x = hx / hz
      shield.position.set(0, 0.016, -0.004)
      for (const edge of [-1, 1]) {
        const rim = add(head, new THREE.CylinderGeometry(reach * 1.01, reach * 1.01, 0.005, 28, 1, true, -1.07, 2.14), frameMat, quiet)
        rim.scale.x = hx / hz
        rim.position.set(0, 0.016 + edge * 0.019, -0.004)
      }
    } else {
      // Heart-shaped lenses in a bright frame
      const heart = new THREE.Shape()
      heart.moveTo(0, -0.013)
      heart.bezierCurveTo(-0.021, 0, -0.019, 0.017, -0.0095, 0.017)
      heart.bezierCurveTo(-0.004, 0.017, 0, 0.013, 0, 0.008)
      heart.bezierCurveTo(0, 0.013, 0.004, 0.017, 0.0095, 0.017)
      heart.bezierCurveTo(0.019, 0.017, 0.021, 0, 0, -0.013)
      const lensShape = new THREE.ExtrudeGeometry(heart, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.0018, bevelSegments: 1, curveSegments: 8 })
      for (const side of [-1, 1]) {
        const x = side * 0.037
        const lens = add(head, side < 0 ? lensShape : lensShape.clone(), frameMat, quiet)
        lens.position.set(x, 0.012, face(x, 0.012, -0.002))
        lens.rotation.y = side * 0.32
        const tint = add(head, new THREE.ExtrudeGeometry(heart, { depth: 0.002, bevelEnabled: false, curveSegments: 8 }), lensMat, quiet)
        tint.scale.setScalar(0.8)
        tint.position.set(x, 0.0135, face(x, 0.012, 0.004))
        tint.rotation.y = side * 0.32
      }
      rod(head, [-0.012, 0.022, face(0, 0.022, 0.002)], [0.012, 0.022, face(0, 0.022, 0.002)], 0.0025, frameMat)
    }
  }
  if (glasses?.id === 'eyePatch') {
    // A pirate's patch over the right eye (the other still shows), its strap running up across the
    // forehead to the far temple and on round the back of the head, just outside it
    const patchMat = toon(glasses.colors.frame)
    const x = -0.036
    const patch = ellipsoid(head, [0.031, 0.027, 0.008], [x, 0.016, face(x, 0.016, 0.005)], patchMat, quiet)
    patch.rotation.set(-0.05, -0.34, 0.12)
    const onHead = (a) => {
      const y = 0.028 + 0.036 * Math.sin(a)
      const across = Math.sqrt(Math.max(0.02, 1 - (y / hy) ** 2) / ((Math.sin(a) / hx) ** 2 + (Math.cos(a) / hz) ** 2)) * 1.035
      return new THREE.Vector3(Math.sin(a) * across, y, Math.cos(a) * across)
    }
    const strap = new THREE.CatmullRomCurve3(Array.from({ length: 32 }, (_, k) => onHead((k / 32) * Math.PI * 2)), true)
    add(head, new THREE.TubeGeometry(strap, 64, 0.0032, 5, true), patchMat, quiet)
  } else if (glasses?.clear) {
    // Round frames over the eyes, a bridge between them and the arms back to the ears
    const frameMat = toon(glasses.colors.frame)
    for (const side of [-1, 1]) {
      const x = side * 0.036
      const rim = ring(head, 0.024, 0.0026, [x, 0.008, face(x, 0.008, 0.007)], [0, side * 0.32, 0], frameMat)
      rim.scale.set(1, 0.9, 1)
      rod(head, [side * 0.056, 0.016, face(side * 0.056, 0.016, 0.002)], [side * hx * 0.99, 0.016, -0.012], 0.0022, frameMat)
    }
    rod(head, [-0.015, 0.018, face(0, 0.018, 0.005)], [0.015, 0.018, face(0, 0.018, 0.005)], 0.0024, frameMat)
  }
  scope = null
  if (look.earrings) {
    for (const side of [-1, 1]) ring(head, 0.013, 0.0028, [side * hx * 1.05, -0.04, 0], [0, side * 0.85, 0], gold)
  }
  const hat = look.hat
  if (look.hair === 'sidePony') {
    ring(flow, 0.021, 0.006, [0, -0.003, 0], [0.76, 0, 0.16], toon('#57362a'))
    ring(flow, 0.022, 0.002, [0, -0.008, 0.005], [0.76, 0, 0.16], gold)
  } else if (look.hair === 'ponytail') {
    ring(flow, 0.023, 0.008, [0, 0, -0.009], [0.18, 0, 0], toon(look.trim))
  } else if (look.hair === 'bun' || look.hair === 'tied') {
    ring(flow, 0.027, 0.006, [0, -0.013, 0], [Math.PI / 2 + 0.6, 0, 0], toon(look.trim))
  }

  // Hats
  const hatMat = toon(look.hatColor)
  let crownAt = 0.092
  scope = 'hat'
  if (look.wear.hat?.id === 'trailHat') {
    trailHat(head, look.wear.hat.colors, add)
    crownAt = 0.176
  } else if (hat === 'sunhat') {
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
  } else if (hat === 'bandana') {
    // A scarf tied over the head: snug over the crown, a rolled edge across the brow and round the
    // back, knotted behind one ear with its two ends hanging loose
    const scarf = new THREE.Group()
    scarf.position.set(0, 0.024, -0.004)
    scarf.rotation.x = -0.28
    head.add(scarf)
    const size = look.hair === 'bob' ? 0.124 : 0.114
    add(scarf, new THREE.SphereGeometry(size, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.53), hatMat)
    const rim = -size * Math.sin(Math.PI * 0.03)
    ring(scarf, size * 1.005, 0.008, [0, rim, 0], [Math.PI / 2, 0, 0], hatMat)
    const knotAt = [-Math.sin(0.62) * size, rim - 0.004, -Math.cos(0.62) * size - 0.006]
    ellipsoid(scarf, [0.019, 0.017, 0.015], knotAt, hatMat)
    const tail = (radii, dx, dy, dz, lean) => {
      const end = ellipsoid(scarf, radii, [knotAt[0] + dx, knotAt[1] + dy, knotAt[2] + dz], hatMat)
      end.rotation.set(0.35, 0, lean)
    }
    tail([0.014, 0.04, 0.0045], -0.012, -0.04, -0.008, 0.4)
    tail([0.012, 0.033, 0.0045], 0.01, -0.036, -0.014, -0.22)
    crownAt = 0.15
  } else if (hat === 'santa' || hat === 'elf') {
    // Christmas hats: a soft cone on a rolled brim. Santa's flops over to one side and back, red on
    // a white fur brim with a white pompom; the elf's stands tall and curls forward at its tip, green
    // on a red brim with a gold bell
    const santa = hat === 'santa'
    const cap = new THREE.Group()
    cap.position.set(0, 0.045, -0.006)
    cap.rotation.x = -0.24
    head.add(cap)
    const size = look.hair === 'bob' ? 0.124 : 0.114
    const trim = santa ? white : toon('#e23a3a')
    const bend = santa
      ? [[0, 0.004, 0], [0, 0.1, -0.018], [0.03, 0.165, -0.065], [0.075, 0.15, -0.125]]
      : [[0, 0.004, 0], [0, 0.13, -0.03], [0.004, 0.22, -0.02], [0, 0.27, 0.025]]
    const radii = santa ? [size * 0.98, size * 0.66, size * 0.36, size * 0.13] : [size * 0.98, size * 0.48, size * 0.2, size * 0.06]
    for (let k = 0; k < bend.length - 1; k++) taper(cap, bend[k], bend[k + 1], radii[k], radii[k + 1], hatMat)
    ring(cap, size * 1.01, santa ? 0.022 : 0.016, [0, 0, 0], [Math.PI / 2, 0, 0], trim)
    // The elf's white stripe, snug round the cone just above the brim
    if (!santa) ring(cap, size * 0.875, 0.006, [0, 0.03, -0.004], [Math.PI / 2, 0, 0], white)
    const tip = bend.at(-1)
    ellipsoid(cap, santa ? [0.03, 0.03, 0.03] : [0.019, 0.019, 0.019], tip, santa ? white : toon('#f4c95d', { emissive: '#4a3000' }))
    crownAt = santa ? 0.19 : 0.22
  }
  scope = null
  if (look.shades === 'up') {
    // Pushed up on top of the head
    const lens = toon(look.lens)
    for (const side of [-1, 1]) {
      const glass = ellipsoid(head, [0.032, 0.02, 0.01], [side * 0.036, 0.09, 0.06], lens, quiet)
      glass.rotation.set(-0.75, side * 0.3, 0)
    }
    rod(head, [-0.008, 0.092, 0.07], [0.008, 0.092, 0.07], 0.003, lens)
  }

  // The all-time treasure board's #1: a gold crown worn at a slight tilt. A band flaring a little toward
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
  const rig = { pelvis, torso, head, eyes, lids, flow, legs, arms, woman }
  const material = outfitMaterial(look, shortsLength, topMat.map)
  const body = attachBody(root, rig, D, look, material)
  // Measure once, including tall hats and the treasure crown, before posing.
  head.updateWorldMatrix(true, false)
  const height = new THREE.Box3().setFromObject(head, true).max.y
  return {
    root,
    rig,
    height,
    dispose: () => {
      body.skeleton.dispose()
      if (body.material !== skinMaterial(look)) body.material.dispose()
      root.traverse((node) => {
        if (node.isMesh && node !== body && !node.material.isShaderMaterial) node.geometry.dispose()
      })
    },
  }
}
