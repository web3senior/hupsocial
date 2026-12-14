/**
 * @file components/island/islanderFigure.js
 * @description The players' own figures on Hup Island, in the same toon style as the beach-goers
 * (propBuilders' beachFigure) but dressed for a day out rather than a swim, so a player never
 * reads as one of the island's own wanderers. `islanderLook(seed, gender)` picks everything from
 * a player's presence id, so everyone sees the same person, and the figure (a girl or a boy) from
 * what they chose, else from the seed too: build (adult women and men), skin, hair
 * (waves, ponytail, bob, bun; quiff, buzz, curls, tied back) and its colour, a plain top (crop top,
 * tee, tank, swimsuit, cut-out swimsuit, string bikini, or none), a tie-side bikini or shorts (denim cut-offs, board
 * shorts, chinos), flip-flops, eyes with brows and lashes, earrings, freckles and a beard. That's
 * everyone's basics; the rest is bought in the Closet (config/islandWardrobe.js): an open aloha
 * shirt over the top, fruit-print swimwear, a hat (straw sun hat, cap either way round, bucket hat),
 * sunglasses, a necklace, a watch or a bangle, and the wardrobe's own pieces.
 *
 * `buildIslander(look)` builds it in metres, standing on y = 0 and facing +Z, and returns the
 * joints to animate (`rig`). Each rigid part's meshes are merged by material once built, so a
 * crowd of players stays cheap to draw.
 */

import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { surfacePatch } from './figureGeometry'
import { WARDROBE_SLOTS, findWear } from '@/config/islandWardrobe'
import { GENDERS } from './islandSocial'
import { gradientMap, outline, toon } from './toon'

const UP = new THREE.Vector3(0, 1, 0)
// Players stand a little taller than the beach-goers, and their heads a little bigger, so they read
// from the follow camera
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
  hair: { girl: ['waves', 'ponytail', 'bob', 'bun', 'quiff', 'buzz', 'curls', 'tied'], boy: ['quiff', 'buzz', 'curls', 'tied', 'waves', 'ponytail', 'bob', 'bun'] },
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

// Cut-out garments' masked materials, by cut, body and material (see buildIslander's cutGarment)
const cutCache = new Map()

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
      const key = `${child.material.uuid}|${child.castShadow}|${child.userData.line}|${child.userData.slot}`
      if (!buckets.has(key)) buckets.set(key, [])
      buckets.get(key).push(child)
    }
    for (const list of buckets.values()) {
      const { material, castShadow, userData } = list[0]
      const geometries = list.map((part) => {
        part.updateMatrix()
        const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone()
        for (const name of Object.keys(geometry.attributes)) {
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
  // Both are drawn long in the leg with a small head, about seven and a half heads tall, the way
  // stylised game heroes are, rather than the big-headed toy look.
  // A V: broad shoulders and chest over a narrow waist and lean hips, with strong arms. The torso's
  // foot and the thighs' tops sit inside the hips, so nothing pokes out as a ledge or a seam line
  man: {
    pelvisY: 0.985, hips: [0.142, 0.122, 0.094], thighX: 0.072, thigh: [0.46, 0.084, 0.054], shin: [0.435, 0.053, 0.036], depth: 0.66,
    thighShape: [[0, 0.07], [0.12, 0.084], [0.3, 0.082], [0.6, 0.07], [0.88, 0.056], [1, 0.054]],
    shinShape: [[0, 0.054], [0.15, 0.054], [0.35, 0.052], [0.62, 0.044], [0.88, 0.036], [1, 0.035]],
    calf: [[0.046, 0.1, 0.042], [0, -0.13, -0.026]],
    torso: [[0, -0.07], [0.128, -0.06], [0.128, 0.02], [0.12, 0.12], [0.132, 0.2], [0.16, 0.3], [0.187, 0.38], [0.197, 0.44], [0.163, 0.5], [0.088, 0.535], [0, 0.545]],
    shoulder: [0.206, 0.47], arm: [0.295, 0.05, 0.037], fore: [0.265, 0.038, 0.029], hand: [0.028, 0.052, 0.038], neck: 0.057, headY: 0.72, head: [0.102, 0.112, 0.104], headScale: 1.1,
  },
  // An hourglass: wide, round hips over full thighs, a narrow waist, a full bust
  woman: {
    pelvisY: 0.955, hips: [0.19, 0.135, 0.13], thighX: 0.09, thigh: [0.44, 0.094, 0.05], shin: [0.42, 0.05, 0.03], depth: 0.7,
    thighShape: [[0, 0.094], [0.2, 0.092], [0.5, 0.078], [0.82, 0.057], [1, 0.05]],
    shinShape: [[0, 0.05], [0.15, 0.05], [0.32, 0.048], [0.6, 0.04], [0.86, 0.031], [1, 0.03]],
    calf: [[0.04, 0.09, 0.036], [0, -0.13, -0.024]],
    torso: [[0, -0.07], [0.178, -0.06], [0.163, 0.02], [0.124, 0.1], [0.103, 0.15], [0.105, 0.19], [0.122, 0.24], [0.143, 0.3], [0.149, 0.38], [0.145, 0.44], [0.122, 0.49], [0.068, 0.52], [0, 0.53]],
    shoulder: [0.162, 0.45], arm: [0.285, 0.037, 0.029], fore: [0.25, 0.028, 0.022], hand: [0.021, 0.042, 0.03], neck: 0.042, headY: 0.705, head: [0.098, 0.11, 0.1], headScale: 1.08,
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
  const shade = toon(darker(look.skin, 0.95))
  const hairMat = toon(look.hairColor)
  const white = toon('#ffffff')
  const gold = toon('#f4c95d', { emissive: '#5a3a08' })
  const ink = toon('#2a1d18')
  // An aloha shirt (a Closet item) goes on open over whatever top is worn
  const aloha = look.overshirt ? alohaMaterial(look.overshirt) : null
  // Swimwear for a piece of about `radius`: plain, or in its fruit print, tiled to keep the fruit one
  // size on a cup and round the hips. Its strings are plain, the print's ground colour
  const swimMat = (radius) => (look.print ? printMaterial(look.print, Math.max(1, Math.round((2 * Math.PI * radius) / 0.24))) : toon(look.swim))
  const stringMat = toon(look.print ? look.print[0] : look.swim)
  // A print (a Closet item) is on the whole outfit, top and bottoms alike, not only on swimwear
  // A one-piece, plain or cut-out, is swimwear: it takes the swim colour or print
  const suit = onePiece(look.top)
  const topMat = suit || look.print ? swimMat(0.12) : toon(look.topColor)
  const sleeved = look.top === 'tee' || look.top === 'hero'
  const bottomMat = look.print ? swimMat(0.1) : toon(look.bottomColor)
  // Round a shorts leg, a smaller tile so the fruit stays one size
  const legMat = look.print ? swimMat(0.075) : bottomMat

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
    mass([0.05 * k, 0.05, 0.098 * k], [0, base + 0.012, zc - 0.012], 0.24, upperMat)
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

  // A hand, hanging from the wrist at the group's origin: `side` is its arm's, `size` BUILD's
  // [thickness, length, width]. The palm faces the body (-side x), the thumb forward (+z)
  const handOf = (hand, side, [thick, length, width], material = skin) => {
    const th = thick * 0.6
    const inward = -side
    const palmY = -length * 0.6
    // The palm, flat and a touch wider across the knuckles, and the pad at the thumb's root
    ellipsoid(hand, [th, length * 0.55, width * 0.8], [0, palmY, 0], material)
    ellipsoid(hand, [th * 0.95, length * 0.3, width * 0.38], [inward * th * 0.3, palmY + length * 0.14, width * 0.46], material, { line: false })
    // A bone and its far joint, from `from` along `angles` ([curl in toward the palm, fan across])
    const along = (from, curl, fan, reach) => {
      const dir = new THREE.Vector3(inward * Math.sin(curl), -Math.cos(curl), Math.sin(fan)).normalize()
      return from.clone().addScaledVector(dir, reach)
    }
    // [across the palm (+ toward the thumb), length]: index, middle, ring, little
    const knuckleY = palmY - length * 0.45
    for (const [across, size] of [[0.62, 0.92], [0.2, 1], [-0.22, 0.94], [-0.6, 0.76]]) {
      const r = width * 0.15 * (0.8 + 0.2 * size)
      const fan = across * 0.12
      const knuckle = new THREE.Vector3(inward * th * 0.1, knuckleY + r, across * width * 0.66)
      const joint = along(knuckle, 0.32, fan, length * 0.42 * size)
      const tip = along(joint, 0.85, fan, length * 0.34 * size)
      taper(hand, knuckle.toArray(), joint.toArray(), r, r * 0.92, material, { cast: false })
      taper(hand, joint.toArray(), tip.toArray(), r * 0.92, r * 0.78, material, { cast: false })
    }
    // The thumb: from the pad, forward and down, its tip turning in toward the fingers
    const r = width * 0.19
    const root = new THREE.Vector3(inward * th * 0.35, palmY + length * 0.12, width * 0.72)
    const joint = root.clone().add(new THREE.Vector3(inward * 0.3, -0.72, 0.62).normalize().multiplyScalar(length * 0.34))
    const tip = joint.clone().add(new THREE.Vector3(inward * 0.62, -0.72, 0.3).normalize().multiplyScalar(length * 0.28))
    taper(hand, root.toArray(), joint.toArray(), r, r * 0.9, material, { cast: false })
    taper(hand, joint.toArray(), tip.toArray(), r * 0.9, r * 0.75, material, { cast: false })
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
    const beltMat = hero ? trimMat : look.bottom === 'chino' ? toon('#3a2a20') : bottomMat
    // A hero suit's belt is a band round the suit itself (with the torso, below)
    if (!hero) ring(pelvis, 1, 0.055, [0, waist, -0.006], [Math.PI / 2, 0, 0], beltMat, [hips[0] * across * 1.06, hips[2] * across * 1.06, 0.12])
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
  } else if (look.bottom === 'tie' || suit) {
    // Behind: a cheeky cut, the lower curve of the seat bare, rising toward the sides
    const backFloor = (ax) => -0.15 + 0.2 * (ax / 0.17) ** 1.5
    // In front: narrowing to a V, the leg cut high over the hips
    const frontFloor = (ax) => -0.15 + 0.3 * (ax / 0.115) ** 1.5
    if (suit) {
      seatPatch((x, y, z) => {
        const ax = Math.abs(x)
        return Math.min(0.1 - y, y - Math.min(z > 0 ? frontFloor(ax) : backFloor(ax), 0.084))
      }, 1.025, swimMat, [96, 64])
    } else {
      // A tie-side string bikini: a small panel in front and behind, a string round the hips
      const band = 0.03
      seatPatch((x, y, z) => {
        const ax = Math.abs(x)
        return Math.min(band - y, y - (z > 0 ? frontFloor(ax) : backFloor(ax)))
      }, 1.025, swimMat, [96, 64])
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
    if (hero) {
      scope = 'jacket'
      limb(thigh, [0, 0.02, 0], [-side * 0.016, -thighLength, 0], D.thighShape.map(([t, r]) => [t, r * 1.04 + 0.002]), topMat, 40)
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
      // The shorts' leg, wider than the thigh, with a frayed hem (denim) or a turned-up cuff (chinos)
      const t = shortsLength / thighLength
      const end = [-side * 0.016 * t, -shortsLength, 0]
      const bottomRadius = shapeAt(D.thighShape, t) * 1.16
      taper(thigh, [0, 0.045, 0], end, thighTop * 1.15, bottomRadius, legMat, { cap: false })
      if (look.bottom === 'denim') ring(thigh, bottomRadius, 0.007, end, [Math.PI / 2, 0, 0], toon('#dfe9f7'))
      if (look.bottom === 'chino') ring(thigh, bottomRadius * 1.02, 0.011, [end[0], end[1] + 0.012, 0], [Math.PI / 2, 0, 0], toon(darker(look.bottomColor, 0.88)))
      if (look.bottom === 'board') rod(thigh, [side * thighTop * 1.15, 0.03, 0], [side * bottomRadius - side * 0.016 * t, -shortsLength + 0.01, 0], 0.009, toon(look.stripe))
    }
    const knee = new THREE.Group()
    knee.position.set(-side * 0.016, -thighLength, 0)
    thigh.add(knee)
    limb(knee, [0, 0, 0], [0, -shinLength, -0.008], D.shinShape)
    ellipsoid(knee, D.calf[0], D.calf[1], skin)
    if (hero) {
      // Tights down the shin, and a boot's shaft in the trim over its lower part
      scope = 'jacket'
      limb(knee, [0, 0, 0], [0, -shinLength, -0.008], D.shinShape.map(([t, r]) => [t, r * 1.05 + 0.002]), topMat)
      ellipsoid(knee, D.calf[0].map((r) => r * 1.05 + 0.002), D.calf[1], topMat)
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
    const kicks = look.wear?.shoes
    if (kicks) {
      scope = 'shoes'
      sneaker(foot, footY, kicks)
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
  // `open` leaves a gap down the front; `from` and `span` (radians round from the front) draw only
  // a panel of it instead
  const garment = (y0, y1, grow, material, { open = 0, line = true, from, span, fine = false } = {}) => {
    const steps = Math.max(2, Math.ceil((y1 - y0) / (fine ? 0.01 : 0.02)))
    const points = []
    for (let k = 0; k <= steps; k++) {
      const y = y0 + ((y1 - y0) * k) / steps
      points.push([radiusAt(profile, y) * grow + 0.003, y])
    }
    return lathe(torso, points, D.depth, [0, 0, -0.006], material, { segments: fine ? 64 : 36, phiStart: from ?? open / 2, phiLength: span ?? Math.PI * 2 - open, line })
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
  // A garment with openings cut into it, where `keep(phi, y)` is false (`phi` 0 at the front to π
  // at the back, either side). The openings are an alpha mask over the lathe's own UVs (u round,
  // v up), so the cut edges stay smooth however close the camera comes; one mask per material
  // and body, kept for every figure after
  const cutGarment = (y0, y1, grow, material, keep, key) => {
    const cacheKey = `${key}|${woman}|${material.uuid}`
    if (!cutCache.has(cacheKey)) {
      const width = 512
      const height = 256
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      const image = context.createImageData(width, height)
      for (let row = 0; row < height; row++) {
        // The canvas's top row is the texture's top (v = 1)
        const y = y0 + (1 - (row + 0.5) / height) * (y1 - y0)
        for (let column = 0; column < width; column++) {
          const around = ((column + 0.5) / width) * Math.PI * 2
          const shade = keep(Math.min(around, Math.PI * 2 - around), y) ? 255 : 0
          const at = (row * width + column) * 4
          image.data[at] = image.data[at + 1] = image.data[at + 2] = shade
          image.data[at + 3] = 255
        }
      }
      context.putImageData(image, 0, 0)
      const cut = material.clone()
      cut.alphaMap = new THREE.CanvasTexture(canvas)
      cut.alphaTest = 0.5
      cutCache.set(cacheKey, cut)
    }
    return garment(y0, y1, grow, cutCache.get(cacheKey), { line: false, fine: true })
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
  } else if (look.top === 'tank') {
    garment(0.0, 0.42, 1.04, topMat)
    strap(0.085, 0.41, topMat, 0.014)
  } else if (look.top === 'crop') {
    garment(0.2, 0.44, 1.06, topMat)
    strap(0.07, 0.43, topMat, 0.007)
  } else if (look.top === 'swimsuit') {
    // Up to the bust on Body 2 (the cups go on with it below); a singlet over the chest on Body 1
    garment(-0.03, woman ? 0.31 : 0.43, 1.065, topMat, { line: false })
    if (!woman) strap(0.085, 0.42, topMat, 0.012)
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
  } else if (look.top === 'cutout') {
    // The same one-piece with curved openings cut into it: an oval at each side of the waist, a
    // plunging V down the front to the bust and a scooped back. `phi` runs round from the front
    const top = woman ? 0.31 : 0.43
    const waist = woman ? 0.14 : 0.165
    const plunge = woman ? 0.17 : 0.27
    const scoop = woman ? 0.13 : 0.22
    cutGarment(-0.01, top, 1.065, topMat, (phi, y) => {
      const side = ((phi - 1.5) / 0.78) ** 2 + ((y - waist) / (woman ? 0.07 : 0.08)) ** 2 < 1
      const vee = y > plunge && phi < 0.32 * ((y - plunge) / (top - plunge)) ** 0.8
      const back = y > scoop && phi > Math.PI - 0.95 * Math.min(1, ((y - scoop) / 0.06) ** 0.5)
      return !side && !vee && !back
    }, 'cutout')
    if (!woman) strap(0.085, 0.42, topMat, 0.012)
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

  if (woman) {
    // The bust: covered by the top, or in a bikini's triangle cups (the string bikini, or under the
    // open shirt), with a halter round the neck and a band round the back
    const bustRadius = 0.064
    const covered = look.top === 'crop' || look.top === 'tee' || look.top === 'tank' || suit || Boolean(hero)
    // Nude or shirtless (18+, toplessOn): the bust bare, with a nipple and no cups, strings or band
    const bare = look.top === 'nude' || look.top === 'shirtless'
    const cupMat = covered && !suit ? topMat : swimMat(bustRadius)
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
    if (look.top === 'crop' || look.top === 'tee' || look.top === 'tank' || hero) ellipsoid(torso, [0.05, 0.05, 0.03], [0, 0.302, 0.086], topMat, quiet)
    if (suit) strap(0.07, 0.34, topMat, 0.007)
    if (look.top !== 'tee' && look.top !== 'tank' && !suit && !hero) ellipsoid(torso, [0.006, 0.008, 0.004], [0, 0.11, front(0.11) + 0.004], shade, quiet)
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
    // Pecs (under the shirt, or bare), and abs and a navel on a bare front. A crop top covers the
    // chest and leaves the midriff; a bikini puts a triangle cup over each pec
    const clothed = look.top === 'tee' || look.top === 'tank' || look.top === 'crop' || suit || Boolean(hero)
    const midriff = look.top !== 'tee' && look.top !== 'tank' && !suit && !hero
    const bikini = look.top === 'bikini'
    const areola = toon(darker(look.skin, 0.74))
    const pec = [0.082, 0.046, 0.025]
    for (const side of [-1, 1]) {
      const z = front(0.37, 0.075) - 0.01
      ellipsoid(torso, pec.map((r) => r * (clothed ? 1.1 : 1)), [side * 0.075, 0.37, z], clothed ? topMat : skin, { line: false })
      if (bikini) {
        // A triangle cup over the pec, its point toward the neck, and a halter string from it
        const r = pec.map((value) => value * 1.12)
        const cup = add(torso, surfacePatch(r, (x, y, zz) => Math.min(zz / r[2] + 0.15, y / r[1] + 0.8, (0.95 - y / r[1]) * 0.55 - Math.abs(x / r[0] + side * 0.12)), 40, 28, { uv: Boolean(swimMat(0.05).map) }), swimMat(0.05), { line: false })
        cup.position.set(side * 0.075, 0.37, z)
        rod(torso, [side * 0.068, 0.37 + r[1] * 0.92, z + r[2] * 0.4], [side * 0.03, 0.54, -0.04], 0.0045, stringMat)
      } else if (!clothed) {
        // A bare chest on Body 1: small, flat nipples low on each pec
        ellipsoid(torso, [0.0075, 0.0075, 0.003], [side * 0.078, 0.356, z + 0.023], areola, quiet)
      }
    }
    if (bikini) {
      // The band round the back, under the cups
      const y = 0.335
      const r = radiusAt(profile, y)
      ring(torso, 1, 0.025, [0, y, -0.006], [Math.PI / 2, 0, 0], stringMat, [r * 1.03 + 0.002, r * D.depth * 1.03 + 0.002, 0.22])
    }
    if (midriff) {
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
    const capRadii = woman ? [0.05, 0.045, 0.048] : [0.07, 0.062, 0.063]
    if (jacket || aloha) scope = 'jacket'
    ellipsoid(torso, jacket ? capRadii.map((r) => r * 1.14) : capRadii, [side * (shoulderX - 0.012), shoulderY + 0.003, -0.012], jacket ? jacketMats.sleeve : aloha ?? (sleeved ? topMat : skin), { line: false })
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
    taper(splay, [0, 0, 0], [0, -armLength, 0], armTop, armBottom)
    // His biceps: a swell down the front of the upper arm (kept inside a sleeve's hem)
    if (!woman && !hero) ellipsoid(splay, [armTop * 0.94, armLength * 0.27, armTop * 0.98], [0, -armLength * 0.47, 0.006], skin, { line: false })
    if (side === -1 && inked('arm')) {
      scope = 'tattoo'
      decal(splay, (armTop + armBottom) / 2 * 1.06 + 0.002, -armLength * 0.6, -Math.PI / 2, 0.09, 0.1, tattooMat)
      scope = null
    }
    if (jacket || aloha) scope = 'jacket'
    if (jacket) {
      // The jacket's long sleeve, roomy over the arm (any short sleeve under it stays hidden)
      taper(splay, [0, 0.035, 0], [0, -armLength, 0], armTop * 1.45, armBottom * 1.5, jacketMats.sleeve, { cap: false })
    } else if (hero) {
      // The suit's sleeve, close down the whole arm
      scope = 'jacket'
      taper(splay, [0, 0.035, 0], [0, -armLength - 0.01, 0], armTop * 1.16, armBottom * 1.22, topMat, { cap: false })
    } else if (aloha || sleeved) {
      // Short sleeves, loose on the aloha shirt (over a tee's own)
      const loose = aloha ? 1.75 : 1.35
      taper(splay, [0, 0.035, 0], [0, -(aloha ? 0.15 : 0.12), 0], armTop * loose, armTop * (loose - 0.12), aloha ?? topMat, { cap: false })
    }
    scope = null
    const elbow = new THREE.Group()
    elbow.position.y = -armLength
    elbow.rotation.x = -0.2
    splay.add(elbow)
    taper(elbow, [0, 0, 0], [0, -foreLength, 0], foreTop, foreBottom)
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
    // The hand turns at the wrist (`hand`). Hanging, its palm faces the body (-side) with the thumb
    // forward: a flat palm, a pad at the thumb's root, four fingers of two joints each, curled a little
    // in toward the palm and fanned slightly, and a thumb angling forward and in
    const hand = new THREE.Group()
    hand.position.y = -foreLength
    elbow.add(hand)
    // A classic hero suit's gloves are the suit's own
    handOf(hand, side, D.hand, hero?.classic ? topMat : skin)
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
  taper(torso, [0, D.headY - 0.23, -0.012], [0, D.headY - 0.09, 0], D.neck, D.neck * 0.92)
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
  head.position.set(0, D.headY, 0.012)
  head.scale.setScalar(D.headScale)
  torso.add(head)
  const [hx, hy, hz] = D.head
  ellipsoid(head, D.head, [0, 0, 0], skin)
  // On the face's surface at (x, y)
  const face = (x, y, lift = 0) => hz * Math.sqrt(Math.max(0, 1 - (x / hx) ** 2 - (y / hy) ** 2)) + lift
  const glasses = look.wear?.face ?? null
  if (!woman) ellipsoid(head, [0.086, 0.06, 0.088], [0, -0.048, 0.008], skin, { line: false })
  for (const side of [-1, 1]) ellipsoid(head, [0.014, 0.026, 0.012], [side * hx * 0.98, -0.006, -0.004], skin, { line: false })
  ellipsoid(head, [0.011, 0.013, 0.012], [0, -0.012, face(0, -0.012, -0.002)], skin, quiet)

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
  } else {
    scope = null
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
  scope = 'face'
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
      const rim = ring(head, 0.021, 0.0026, [x, 0.012, face(x, 0.012, 0.004)], [0, side * 0.32, 0], frameMat)
      rim.scale.set(1, 0.9, 1)
      rod(head, [side * 0.056, 0.016, face(side * 0.056, 0.016, 0.002)], [side * hx * 0.99, 0.016, -0.012], 0.0022, frameMat)
    }
    rod(head, [-0.015, 0.018, face(0, 0.018, 0.005)], [0.015, 0.018, face(0, 0.018, 0.005)], 0.0024, frameMat)
  }
  scope = null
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
  scope = 'hat'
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
  return {
    root,
    rig: { pelvis, torso, head, flow, legs, arms, woman },
    dispose: () =>
      root.traverse((node) => {
        if (node.isMesh && !node.material.isShaderMaterial) node.geometry.dispose()
      }),
  }
}
