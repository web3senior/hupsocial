/**
 * @file components/island/vogelstellerFigure.js
 * @description Fabian Vogelsteller as a painted statue, made from his photo and with his permission:
 * standing easy, waving at whoever arrives, his other hand in his jeans pocket, in his navy
 * crew-neck sweater. Built life size in metres, feet on y = 0 and facing +z, in the island's
 * toon look (pure three.js).
 *
 * The head is carved from one dense sphere: shaped into a skull, then brow, almond eye sockets,
 * nose, cheekbones, smiling lips, chin and the short beard raised or sunk along its normals, to
 * his photo's proportions. Its skin and beard are painted into vertex colours, and a face map
 * (projected from the front) adds what needs a fine line: brows, eyelids, lips, nostrils and the
 * grain of the beard. Real eyeballs with blue irises sit in the sockets. His hair is a shell
 * pushed out from the skull, sunk out of sight where it doesn't grow. The body is swept tubes
 * and lathed rings.
 */

import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { gradientMap, toon } from './toon'

// --- His colours, from the photo ---

export const COLORS = {
  skin: '#f1cbb8',
  blush: '#e6a08f',
  hair: '#45301f',
  hairLight: '#6e4b33',
  beard: '#9a643f',
  beardDense: '#80502f',
  brow: '#553826',
  lash: '#3a2619',
  lip: '#cf9486',
  mouth: '#8e5248',
  white: '#f7f5f2',
  iris: '#7395b8',
  irisRim: '#3c5677',
  pupil: '#141317',
  sweater: '#1f2843',
  rib: '#182038',
  denim: '#34405c',
  shoe: '#2b2d33',
  sole: '#efebe3',
}

// --- Proportions ---

/** His head, chin to crown, in metres: the unit the head is carved in. */
const HEAD = 0.26
/** Where the head's middle (halfway from chin to crown) sits on the figure, and how it's held: turned and tipped a little, as in the photo. */
const HEAD_AT = new THREE.Vector3(0, 1.73, 0.012)
const HEAD_TURN = new THREE.Euler(0.02, 0.08, 0.04)
/** His eyes, in head units: measured off the photo. */
const EYE = { x: 0.143, y: 0.058, radius: 0.05, set: 0.06 }

// --- Helpers ---

const { smoothstep } = THREE.MathUtils

/** A soft round bump of height 1 at (cx, cy), `sx` wide and `sy` tall. */
const bump = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2) - (((y - cy) / sy) ** 2))

/** A flat-topped bump with a crisp edge: for shapes with a rim, like the eye openings. */
const plateau = (x, y, cx, cy, sx, sy) => {
  const q = ((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2
  return Math.exp(-q * q)
}

/** A value read off a table of [key, value] pairs, straight between them. */
const along = (table, key) => {
  if (key <= table[0][0]) return table[0][1]
  for (let i = 1; i < table.length; i++) {
    if (key <= table[i][0]) {
      const [k0, v0] = table[i - 1]
      const [k1, v1] = table[i]
      return v0 + ((v1 - v0) * (key - k0)) / (k1 - k0)
    }
  }
  return table[table.length - 1][1]
}

/** A smooth curve through rows of numbers (Catmull-Rom), read at `t` from 0 to rows - 1. */
const through = (rows, t) => {
  const i = Math.min(Math.floor(t), rows.length - 2)
  const f = t - i
  const p0 = rows[Math.max(i - 1, 0)]
  const p1 = rows[i]
  const p2 = rows[i + 1]
  const p3 = rows[Math.min(i + 2, rows.length - 1)]
  return p1.map((_, k) => 0.5 * (2 * p1[k] + (p2[k] - p0[k]) * f + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * f * f + (3 * p1[k] - p0[k] - 3 * p2[k] + p3[k]) * f * f * f))
}

/** A small seeded stream of numbers from 0 to 1, so every visitor sees the same brushwork. */
const seeded = (seed) => {
  let s = seed >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A dense sphere with welded seams (no uv), so normals come out smooth everywhere. */
const weldedSphere = (width, height) => {
  const sphere = new THREE.SphereGeometry(1, width, height)
  sphere.deleteAttribute('uv')
  sphere.deleteAttribute('normal')
  const welded = mergeVertices(sphere)
  sphere.dispose()
  return welded
}

/** Moves each vertex along its normal by `offset(i)`, then smooths the normals again. */
const pushAlongNormals = (geometry, offset) => {
  const position = geometry.attributes.position
  const normal = geometry.attributes.normal
  for (let i = 0; i < position.count; i++) {
    const d = offset(i)
    position.setXYZ(i, position.getX(i) + normal.getX(i) * d, position.getY(i) + normal.getY(i) * d, position.getZ(i) + normal.getZ(i) * d)
  }
  geometry.computeVertexNormals()
  return geometry
}

/** One colour on every vertex, so a part merges with vertex-coloured ones. */
const painted = (geometry, color) => {
  if (geometry.attributes.uv) geometry.deleteAttribute('uv')
  const paint = new THREE.Color(color)
  const colors = new Float32Array(geometry.attributes.position.count * 3)
  for (let i = 0; i < colors.length; i += 3) paint.toArray(colors, i)
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return geometry
}

/**
 * A tube of rings round a closed loop of `ring` points per row, rows joined in order. Faces are
 * wound outward whichever way the rows run, judged against the first row's middle.
 */
function tube(rows, ring, middle) {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(rows.flat(), 3))
  const index = []
  for (let i = 0; i < rows.length / ring - 1; i++) {
    for (let j = 0; j < ring; j++) {
      const a = i * ring + j
      const b = i * ring + ((j + 1) % ring)
      const c = (i + 1) * ring + j
      const d = (i + 1) * ring + ((j + 1) % ring)
      index.push(a, c, b, b, c, d)
    }
  }
  // Wound outward? Compare the first face's normal with the way out from the middle
  const p = geometry.attributes.position
  const v = (k) => new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k))
  const facing = v(index[1]).sub(v(index[0])).cross(v(index[2]).sub(v(index[0])))
  if (facing.dot(v(index[0]).sub(middle)) < 0) {
    for (let k = 0; k < index.length; k += 3) [index[k + 1], index[k + 2]] = [index[k + 2], index[k + 1]]
  }
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}

/** A tube swept along a smooth path, its radius `radius(t)` from 0 at the start to 1 at the end. */
function sweep(points, radius, { segments = 32, ring = 16 } = {}) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal')
  const frames = curve.computeFrenetFrames(segments, false)
  const rows = []
  for (let i = 0; i <= segments; i++) {
    const t = i / segments
    const c = curve.getPointAt(t)
    const r = radius(t)
    const n = frames.normals[i]
    const b = frames.binormals[i]
    for (let j = 0; j < ring; j++) {
      const a = (j / ring) * Math.PI * 2
      const cos = Math.cos(a) * r
      const sin = Math.sin(a) * r
      rows.push([c.x + n.x * cos + b.x * sin, c.y + n.y * cos + b.y * sin, c.z + n.z * cos + b.z * sin])
    }
  }
  return tube(rows, ring, curve.getPointAt(0))
}

/**
 * A body of rings stacked down a profile: each row [y, half width, depth in front, depth behind, z
 * shift], the rings squarish (a superellipse) and joined by a smooth curve through the rows.
 */
function lathe(profile, { rows = 48, ring = 40, square = 2.4 } = {}) {
  const points = []
  for (let i = 0; i <= rows; i++) {
    const [y, width, front, back, shift] = through(profile, (i / rows) * (profile.length - 1))
    for (let j = 0; j < ring; j++) {
      const a = (j / ring) * Math.PI * 2
      const cx = Math.sin(a)
      const cz = Math.cos(a)
      const scale = 1 / Math.pow(Math.abs(cx) ** square + Math.abs(cz) ** square, 1 / square)
      points.push([cx * scale * width, y, cz * scale * (cz > 0 ? front : back) + shift])
    }
  }
  return tube(points, ring, new THREE.Vector3(0, profile[0][0], profile[0][4]))
}

/** A ball sized and placed, for joints, tips and caps. */
const ball = (position, scale, rotation = [0, 0, 0], detail = [20, 14]) =>
  new THREE.SphereGeometry(1, ...detail).deleteAttribute('uv').applyMatrix4(
    new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)), new THREE.Vector3(...(Array.isArray(scale) ? scale : [scale, scale, scale]))),
  )

/** A ring (torus) round an axis, for the sweater's ribbed collar and cuffs. */
const rib = (center, axis, radius, thickness, stretch = [1, 1, 1]) => {
  const ring = new THREE.TorusGeometry(radius, thickness, 10, 40).deleteAttribute('uv')
  ring.scale(...stretch)
  ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis.clone().normalize()))
  return ring.translate(...center)
}

// --- The head ---

/**
 * The skull for a direction on the unit sphere, in head units (chin at y = -0.5, crown at 0.5):
 * squarer across the face than behind, the chin carried forward and the back of the head drawn
 * in toward the neck.
 */
function skull(ux, uy, uz) {
  const y = 0.5 * uy
  const low = 1 - smoothstep(y, -0.5, -0.05)
  const chin = 1 - smoothstep(y, -0.5, -0.3)
  const ring = Math.hypot(ux, uz)
  if (ring < 1e-6) return [0, y, -0.03]
  const cx = ux / ring
  const cz = uz / ring
  const p = uz > 0 ? 2.6 : 2.1
  // Above the eyes the cranium stays broad (a squarer curve over the top); below, the jaw tapers
  const spread = uy > 0 ? Math.cbrt(1 - uy ** 3) : ring
  const square = spread / Math.pow(Math.abs(cx) ** p + Math.abs(cz) ** p, 1 / p)
  const depth = uz > 0 ? 0.42 : 0.47 * (1 - 0.45 * low)
  return [cx * square * 0.31, y, cz * square * depth - 0.03 + (0.1 * low + 0.09 * chin) * Math.max(0, cz)]
}

/** How far the face stands out from the skull at (x, y), front-on, to the photo's proportions. */
function face(x, y) {
  const side = Math.abs(x)
  // The mouth's line, its corners turned up in his slight smile
  const smile = y - 0.012 * (x / 0.1) ** 2
  let d = 0
  d += 0.035 * bump(side, y, 0.15, 0.135, 0.11, 0.03) // brow ridge
  d += 0.015 * bump(x, y, 0, 0.11, 0.05, 0.04) // between the brows
  d -= 0.02 * bump(side, y, 0.14, 0.07, 0.085, 0.06) // under the brow
  d -= 0.04 * plateau(side, y, EYE.x - 0.005, EYE.y - 0.002, 0.048, 0.018) // eye openings
  d += 0.02 * bump(side, y, 0.14, 0.084, 0.055, 0.012) // upper lids, a little hooded
  d += 0.006 * bump(side, y, 0.145, 0.032, 0.045, 0.01) // lower lids
  d += 0.025 * bump(side, y, 0.24, 0, 0.07, 0.05) // cheekbones
  d -= 0.015 * bump(side, y, 0.27, 0.16, 0.05, 0.07) // temples
  d += 0.032 * bump(x, y, 0, 0.05, 0.03, 0.05) // bridge of the nose
  d += 0.085 * bump(x, y, 0, -0.045, 0.03, 0.075) // nose
  d += 0.07 * bump(x, y, 0, -0.115, 0.038, 0.035) // tip
  d += 0.04 * bump(side, y, 0.05, -0.132, 0.03, 0.025) // nostril wings
  d -= 0.02 * bump(side, y, 0.085, -0.15, 0.02, 0.03) // creases beside the wings
  d -= 0.008 * bump(x, y, 0, -0.19, 0.015, 0.02) // groove above the lip
  d += 0.025 * bump(x, smile, 0, -0.245, 0.09, 0.016) // upper lip
  d -= 0.016 * bump(x, smile, 0, -0.262, 0.1, 0.005) // mouth
  d += 0.03 * bump(x, smile, 0, -0.28, 0.07, 0.018) // lower lip
  d -= 0.02 * bump(x, y, 0, -0.33, 0.06, 0.025) // under the lip
  d += 0.05 * bump(x, y, 0, -0.42, 0.1, 0.07) // chin
  d += 0.015 * bump(side, y, 0.27, -0.32, 0.05, 0.06) // jaw corners
  return d
}

// Where his beard starts, by bearing round the head (0 straight ahead): the moustache under his
// nose, the cheek line rising to the sideburns, then along under the jaw past the ears
const BEARD_TOP = [[0, -0.17], [0.2, -0.175], [0.35, -0.2], [0.5, -0.2], [0.7, -0.17], [0.95, -0.12], [1.2, -0.06], [1.32, -0.03], [1.42, -0.08], [1.52, -0.2], [1.65, -0.32], [1.8, -0.45], [2.0, -0.6]]

/** How thick his beard grows at a point, 0 to 1: full on the chin and jaw, lighter up the cheeks, the lips bare. */
function beardDensity(x, y, bearing) {
  const soft = 0.035 + 0.045 * smoothstep(bearing, 0.4, 0.9)
  let grows = 0
  for (const nudge of [-0.04, 0, 0.04]) grows += (1 - smoothstep(y, along(BEARD_TOP, bearing + nudge) - soft, along(BEARD_TOP, bearing + nudge) + 0.005)) / 3
  const lips = 1 - plateau(x, y - 0.012 * (x / 0.1) ** 2, 0, -0.264, 0.1, 0.028)
  const full = 0.45 + 0.55 * Math.max(bump(x, y, 0, -0.4, 0.16, 0.14), 1 - smoothstep(y, -0.36, -0.18))
  return grows * lips * Math.min(1, full)
}

/** A point's bearing round the head from (x, y) on the face, near enough for brushwork. */
const bearingAt = (x, y) => Math.asin(Math.min(1, Math.abs(x) / (0.31 * Math.sqrt(Math.max(0.02, 1 - 4 * y * y)))))

// Where his hair stops, by bearing: a straight hairline across the forehead, down at the temples
// into short sideburns, up over the ears, low at the nape
const HAIRLINE = [[0, 0.37], [0.6, 0.365], [0.95, 0.35], [1.1, 0.28], [1.2, 0.15], [1.3, 0.005], [1.4, 0.005], [1.48, 0.09], [1.7, 0.09], [1.9, -0.08], [2.3, -0.25], [Math.PI, -0.33]]
/** How far the hidden part of the hair shell sits inside the head: deeper than the eye sockets are cut. */
const SUNK = -0.1

/** Hair thickness at a point: short at the sides, fuller on top and swept to his right, parted on his left. */
function hairDepth(x, y, z, uz, bearing) {
  // Averaged over nearby bearings, so where the line runs up and down (sideburns, round the ear) its edge is as soft as along the top
  let grows = 0
  for (const nudge of [-0.05, -0.025, 0, 0.025, 0.05]) {
    const line = along(HAIRLINE, bearing + nudge)
    grows += smoothstep(y, line - 0.016, line + 0.016) / 5
  }
  const top = smoothstep(y, 0.15, 0.45)
  const ahead = Math.max(0, uz)
  const fuller = 1 - smoothstep(x, -0.1, 0.22)
  // Full over the upper sides too, so the top reads broad and squarish rather than a ridge
  const upperSides = bump(y, 0, 0.3, 0, 0.12, 1) * smoothstep(bearing, 0.5, 1.1) * (1 - smoothstep(bearing, 1.9, 2.4))
  let depth = 0.022 + 0.028 * upperSides + top * (0.035 + 0.035 * fuller) * (0.7 + 0.3 * ahead)
  depth += 0.025 * bump(x, y, -0.06, 0.4, 0.2, 0.07) * ahead
  depth -= 0.02 * bump(x, 0, 0.16, 0, 0.012, 1) * smoothstep(y, 0.34, 0.42) * smoothstep(uz, -0.3, 0.1)
  depth += 0.002 * Math.sin(x * 140 + z * 12) * top
  // Clipped short over the ears
  depth *= 1 - 0.35 * smoothstep(bearing, 1.1, 1.45) * (1 - smoothstep(y, 0.1, 0.25))
  return SUNK + (depth - SUNK) * grows
}

/** The face map: what needs a fine line, as a tint the skin colour is multiplied by. */
function faceMap() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 1228
  const g = canvas.getContext('2d')
  const { width, height } = canvas
  // Head units to pixels: x from -0.5 to 0.5 across, y from 0.6 down to -0.6
  const px = (x) => (0.5 + x) * width
  const py = (y) => (0.5 - y / 1.2) * height
  const unit = width
  // The tint that, over skin, comes out as `hex` (the map multiplies the vertex colours)
  const skin = new THREE.Color(COLORS.skin)
  const tint = (hex, alpha = 1) => {
    const want = new THREE.Color(hex)
    const over = new THREE.Color(Math.min(1, want.r / skin.r), Math.min(1, want.g / skin.g), Math.min(1, want.b / skin.b))
    const [r, gg, b] = over.getStyle().match(/[\d.]+/g)
    return `rgba(${r}, ${gg}, ${b}, ${alpha})`
  }
  const curve = (points, color, lineWidth) => {
    g.strokeStyle = color
    g.lineWidth = lineWidth * unit
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.beginPath()
    g.moveTo(px(points[0][0]), py(points[0][1]))
    for (let i = 1; i < points.length - 1; i++) {
      const mx = (points[i][0] + points[i + 1][0]) / 2
      const my = (points[i][1] + points[i + 1][1]) / 2
      g.quadraticCurveTo(px(points[i][0]), py(points[i][1]), px(mx), py(my))
    }
    const last = points[points.length - 1]
    g.lineTo(px(last[0]), py(last[1]))
    g.stroke()
  }
  const blob = (x, y, rx, ry, color, turn = 0) => {
    g.fillStyle = color
    g.beginPath()
    g.ellipse(px(x), py(y), rx * unit, ry * unit, turn, 0, Math.PI * 2)
    g.fill()
  }
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, width, height)
  const random = seeded(1969)

  // Beard grain: fine hairs falling down the chin and jaw, a shade darker than the beard
  for (let k = 0; k < 14000; k++) {
    const x = (random() - 0.5) * 0.7
    const y = -0.08 - random() * 0.5
    if (random() < 1 - smoothstep(y, -0.5, -0.44)) continue
    const density = beardDensity(x, y, bearingAt(x, y))
    if (random() > density * 0.8 * (1 - smoothstep(Math.abs(x), 0.15, 0.24))) continue
    const lean = Math.sign(x) * (0.25 + 0.5 * Math.abs(x) / 0.35) + (random() - 0.5) * 0.5
    const length = 0.008 + random() * 0.01
    g.strokeStyle = `rgba(95, 62, 42, ${0.1 + random() * 0.18})`
    g.lineWidth = 0.0022 * unit
    g.beginPath()
    g.moveTo(px(x), py(y))
    g.lineTo(px(x + Math.sin(lean) * length), py(y - Math.cos(lean) * length))
    g.stroke()
  }

  for (const side of [-1, 1]) {
    const ex = side * EYE.x
    // A soft shadow under the brow and beneath the eye
    const shade = g.createRadialGradient(px(ex), py(EYE.y + 0.01), 0, px(ex), py(EYE.y + 0.01), 0.085 * unit)
    shade.addColorStop(0, tint('#dfa992', 0.55))
    shade.addColorStop(1, tint('#dfa992', 0))
    g.fillStyle = shade
    g.fillRect(px(ex) - 0.1 * unit, py(EYE.y + 0.11), 0.2 * unit, 0.2 * unit)
    // Brows: straight, a little higher at the outer end, drawn hair by hair
    const brow = (t) => [side * (0.065 + 0.19 * t), 0.14 + 0.024 * Math.sin(t * Math.PI * 0.8) - 0.004 * t]
    const thick = (t) => 0.028 * (1 - t) + 0.012 * t
    // A soft wash of colour under the hairs, so the brow reads as one shape
    g.filter = 'blur(3px)'
    g.fillStyle = tint(COLORS.brow, 0.4)
    g.beginPath()
    for (let k = 0; k <= 20; k++) {
      const [bx, by] = brow(k / 20)
      ;(k ? g.lineTo : g.moveTo).call(g, px(bx), py(by + thick(k / 20) * 0.45))
    }
    for (let k = 20; k >= 0; k--) {
      const [bx, by] = brow(k / 20)
      g.lineTo(px(bx), py(by - thick(k / 20) * 0.45))
    }
    g.fill()
    g.filter = 'none'
    for (let k = 0; k < 520; k++) {
      const t = random()
      const [bx, by] = brow(t)
      const y = by + (random() - 0.5) * thick(t)
      const lean = side * (0.45 + 0.85 * t) + (random() - 0.5) * 0.18
      const length = 0.014 + random() * 0.012
      g.strokeStyle = tint(COLORS.brow, 0.35 + random() * 0.4)
      g.lineWidth = 0.0035 * unit
      g.beginPath()
      g.moveTo(px(bx), py(y - length * 0.4))
      g.lineTo(px(bx + Math.sin(lean) * length), py(y - length * 0.4 + Math.cos(lean) * length))
      g.stroke()
    }
    // The upper lid's lash line, the lid's crease above it, and a lighter line along the lower lid
    const inner = side * (EYE.x - 0.05)
    const outer = side * (EYE.x + 0.052)
    curve([[inner, EYE.y - 0.002], [side * (EYE.x - 0.02), EYE.y + 0.02], [side * (EYE.x + 0.022), EYE.y + 0.024], [outer + side * 0.004, EYE.y + 0.006]], tint(COLORS.lash), 0.015)
    curve([[side * (EYE.x - 0.042), EYE.y + 0.03], [side * EYE.x, EYE.y + 0.043], [side * (EYE.x + 0.048), EYE.y + 0.03]], tint('#c98f7a', 0.6), 0.004)
    curve([[inner, EYE.y - 0.004], [side * EYE.x, EYE.y - 0.022], [outer, EYE.y - 0.002]], tint('#9c6a58', 0.55), 0.0035)
    // Nostrils, just showing under the tip
    blob(side * 0.027, -0.148, 0.011, 0.005, tint('#8a5646', 0.4), side * 0.35)
    g.filter = 'blur(10px)'
    curve([[side * 0.032, 0.04], [side * 0.044, -0.04], [side * 0.058, -0.1]], tint('#dba48e', 0.3), 0.018)
    g.filter = 'none'
    // A little colour in the cheeks
    const cheek = g.createRadialGradient(px(side * 0.2), py(-0.07), 0, px(side * 0.2), py(-0.07), 0.08 * unit)
    cheek.addColorStop(0, tint(COLORS.blush, 0.18))
    cheek.addColorStop(1, tint(COLORS.blush, 0))
    g.fillStyle = cheek
    g.fillRect(px(side * 0.2) - 0.08 * unit, py(-0.07) - 0.08 * unit, 0.16 * unit, 0.16 * unit)
  }

  // Lips: a thin upper lip with a soft bow and a fuller lower one, the corners turned up
  const corner = 0.1
  g.fillStyle = tint(COLORS.lip, 0.75)
  g.beginPath()
  g.moveTo(px(-corner), py(-0.252))
  g.bezierCurveTo(px(-0.06), py(-0.243), px(-0.03), py(-0.234), px(0), py(-0.241))
  g.bezierCurveTo(px(0.03), py(-0.234), px(0.06), py(-0.243), px(corner), py(-0.252))
  g.bezierCurveTo(px(0.05), py(-0.262), px(-0.05), py(-0.262), px(-corner), py(-0.252))
  g.fill()
  g.fillStyle = tint(COLORS.lip, 0.65)
  g.beginPath()
  g.moveTo(px(-corner + 0.01), py(-0.256))
  g.bezierCurveTo(px(-0.05), py(-0.266), px(0.05), py(-0.266), px(corner - 0.01), py(-0.256))
  g.bezierCurveTo(px(0.07), py(-0.287), px(-0.07), py(-0.287), px(-corner + 0.01), py(-0.256))
  g.fill()
  curve([[-corner, -0.252], [-0.05, -0.263], [0.05, -0.263], [corner, -0.252]], tint(COLORS.mouth, 0.8), 0.004)

  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  return map
}

/** The map on each eyeball, its pole straight ahead: pupil, a blue iris with a darker rim, white, and a catchlight. */
function eyeMap() {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const g = canvas.getContext('2d')
  const band = (from, to, color) => {
    g.fillStyle = color
    g.fillRect(0, from * 256, 256, (to - from) * 256)
  }
  band(0, 1, COLORS.white)
  const iris = g.createLinearGradient(0, 0.05 * 256, 0, 0.165 * 256)
  iris.addColorStop(0, '#9cb6d0')
  iris.addColorStop(0.7, COLORS.iris)
  iris.addColorStop(1, COLORS.irisRim)
  g.fillStyle = iris
  g.fillRect(0, 0.05 * 256, 256, 0.115 * 256)
  band(0, 0.055, COLORS.pupil)
  // Catchlight up and to one side (u 0.875 is up-left as he faces you)
  g.fillStyle = '#ffffff'
  g.beginPath()
  g.ellipse(0.86 * 256, 0.04 * 256, 14, 4.5, 0, 0, Math.PI * 2)
  g.fill()
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  return map
}

/** The head: skin with its painted beard, the hair, and the eyes, in head units. */
function carveHead() {
  const head = weldedSphere(176, 132)
  const position = head.attributes.position
  const count = position.count
  const unit = Float32Array.from(position.array)
  const base = new Float32Array(count * 3)
  const bearing = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const at = skull(unit[i * 3], unit[i * 3 + 1], unit[i * 3 + 2])
    base.set(at, i * 3)
    position.setXYZ(i, ...at)
    bearing[i] = Math.abs(Math.atan2(unit[i * 3], unit[i * 3 + 2]))
  }
  head.computeVertexNormals()
  // How far forward the skull stands where the eyes go, before the sockets are cut
  let eyeZ = 0
  let nearest = Infinity
  for (let i = 0; i < count; i++) {
    const gap = Math.hypot(base[i * 3] - EYE.x, base[i * 3 + 1] - EYE.y)
    if (base[i * 3 + 2] > 0 && gap < nearest) {
      nearest = gap
      eyeZ = base[i * 3 + 2]
    }
  }
  pushAlongNormals(head, (i) => {
    const x = base[i * 3]
    const y = base[i * 3 + 1]
    const front = 1 - smoothstep(bearing[i], 0.95, 1.3)
    const density = beardDensity(x, y, bearing[i])
    return face(x, y) * front + density * (0.014 + 0.012 * bump(x, y, 0, -0.42, 0.14, 0.1))
  })

  // Skin and beard in vertex colours; the face map projected from the front (the back of the
  // head reads the map's plain edge)
  const colors = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)
  const skin = new THREE.Color(COLORS.skin)
  const blush = new THREE.Color(COLORS.blush)
  const beard = new THREE.Color(COLORS.beard)
  const dense = new THREE.Color(COLORS.beardDense)
  const color = new THREE.Color()
  const hairColor = new THREE.Color()
  for (let i = 0; i < count; i++) {
    const x = base[i * 3]
    const y = base[i * 3 + 1]
    const front = bearing[i] < Math.PI / 2
    uvs[i * 2] = front ? 0.5 + x : x > 0 ? 0.985 : 0.015
    uvs[i * 2 + 1] = 0.5 + y / 1.2
    color.copy(skin).lerp(blush, Math.min(1, 0.18 * bump(Math.abs(x), y, 0.2, -0.06, 0.08, 0.06) + 0.22 * bump(x, y, 0, -0.11, 0.035, 0.035)) * (front ? 1 : 0))
    const density = beardDensity(x, y, bearing[i])
    if (density > 0) color.lerp(hairColor.copy(beard).lerp(dense, bump(x, y, 0, -0.42, 0.12, 0.08)), density * 0.92)
    color.toArray(colors, i * 3)
  }
  head.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  head.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))

  // The hair: a shell over the skull, streaked lighter along the way it's combed
  const hair = weldedSphere(192, 144)
  const hairPosition = hair.attributes.position
  const hairUnit = Float32Array.from(hairPosition.array)
  const hairBase = new Float32Array(hairPosition.count * 3)
  for (let i = 0; i < hairPosition.count; i++) {
    const at = skull(hairUnit[i * 3], hairUnit[i * 3 + 1], hairUnit[i * 3 + 2])
    hairBase.set(at, i * 3)
    hairPosition.setXYZ(i, ...at)
  }
  hair.computeVertexNormals()
  const hairBearing = (i) => Math.abs(Math.atan2(hairUnit[i * 3], hairUnit[i * 3 + 2]))
  pushAlongNormals(hair, (i) => hairDepth(hairBase[i * 3], hairBase[i * 3 + 1], hairBase[i * 3 + 2], hairUnit[i * 3 + 2], hairBearing(i)))
  const hairColors = new Float32Array(hairPosition.count * 3)
  const dark = new THREE.Color(COLORS.hair)
  const light = new THREE.Color(COLORS.hairLight)
  for (let i = 0; i < hairPosition.count; i++) {
    const x = hairBase[i * 3]
    const y = hairBase[i * 3 + 1]
    const z = hairBase[i * 3 + 2]
    const streak = 0.5 + 0.25 * Math.sin(x * 170 + z * 22 + Math.sin(z * 11) * 2.5) + 0.25 * Math.sin(x * 61 - z * 9)
    color.copy(dark).lerp(light, 0.14 + 0.24 * streak * smoothstep(y, 0.15, 0.5)).toArray(hairColors, i * 3)
  }
  hair.setAttribute('color', new THREE.BufferAttribute(hairColors, 3))

  // The eyes: balls with their pole turned straight ahead, set into the openings
  const eyes = [-1, 1].map((side) =>
    new THREE.SphereGeometry(EYE.radius, 32, 24).rotateX(Math.PI / 2).translate(side * EYE.x, EYE.y, eyeZ - EYE.set),
  )

  // The ears: a flat shell with a rolled rim from the top round the back to the lobe
  const rim = new THREE.CatmullRomCurve3([[0.04, 0.07], [0, 0.115], [-0.05, 0.08], [-0.062, 0], [-0.045, -0.075], [0, -0.11], [0.02, -0.095]].map(([z, y]) => new THREE.Vector3(0, y, z)))
  const ears = []
  for (const side of [-1, 1]) {
    const place = new THREE.Matrix4().compose(
      new THREE.Vector3(side * 0.32, -0.05, -0.03),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.1, side * 0.5, -side * 0.1)),
      new THREE.Vector3(1, 1, 1),
    )
    ears.push(ball([0, 0, 0], [0.024, 0.12, 0.066]).applyMatrix4(place))
    ears.push(new THREE.TubeGeometry(rim, 28, 0.013, 8, false).deleteAttribute('uv').translate(side * 0.014, 0, 0).applyMatrix4(place))
  }
  return { head, hair, eyes: mergeGeometries(eyes), ears }
}

// --- The body ---

// The sweater: [y, half width, depth in front, depth behind, z shift], neck to hem
const SWEATER = [
  [1.548, 0.07, 0.066, 0.066, -0.006],
  [1.538, 0.105, 0.078, 0.08, -0.01],
  [1.518, 0.15, 0.09, 0.095, -0.012],
  [1.492, 0.19, 0.105, 0.105, -0.012],
  [1.455, 0.212, 0.115, 0.11, -0.01],
  [1.4, 0.212, 0.125, 0.11, 0],
  [1.32, 0.2, 0.125, 0.105, 0.005],
  [1.22, 0.185, 0.115, 0.1, 0.005],
  [1.12, 0.174, 0.106, 0.098, 0.005],
  [1.04, 0.177, 0.106, 0.102, 0.005],
  [0.985, 0.18, 0.108, 0.104, 0.005],
]
// His jeans' seat, under the sweater, closing between the legs
const SEAT = [
  [1.03, 0.155, 0.09, 0.088, 0.005],
  [0.97, 0.168, 0.098, 0.095, 0.005],
  [0.9, 0.172, 0.1, 0.098, 0.005],
  [0.85, 0.155, 0.09, 0.09, 0.005],
  [0.825, 0.09, 0.055, 0.055, 0.005],
  [0.815, 0.01, 0.01, 0.01, 0.005],
]

/** A point `length` along a direction from `from`. */
const step = (from, direction, length) => {
  const d = new THREE.Vector3(...direction).normalize().multiplyScalar(length)
  return [from[0] + d.x, from[1] + d.y, from[2] + d.z]
}

/** An arm in its sleeve, shoulder to wrist through the elbow, with a ribbed cuff. */
function arm(shoulder, elbow, wrist) {
  const upper = new THREE.Vector3(...elbow).sub(new THREE.Vector3(...shoulder)).normalize()
  const lower = new THREE.Vector3(...wrist).sub(new THREE.Vector3(...elbow)).normalize()
  const path = [shoulder, step(elbow, upper.clone().negate().toArray(), 0.05), elbow, step(elbow, lower.toArray(), 0.05), wrist]
  const sleeve = sweep(path, (t) => 0.056 - 0.014 * smoothstep(t, 0, 0.5) - 0.007 * smoothstep(t, 0.5, 1), { segments: 40, ring: 18 })
  return [sleeve, rib(wrist, lower, 0.034, 0.008)]
}

/** His waving hand: palm forward, fingers up and a little spread, thumb out toward his middle. */
function wavingHand(wrist, up) {
  const parts = [ball([0, 0.05, 0], [0.043, 0.05, 0.017])]
  parts.push(sweep([[0, -0.03, 0], [0, 0.0, 0], [0, 0.03, 0]], () => 0.026, { segments: 4, ring: 14 }))
  const fingers = [[-0.028, 0.062, -0.18], [-0.01, 0.076, -0.06], [0.009, 0.08, 0.04], [0.027, 0.073, 0.15]]
  for (const [x, length, spread] of fingers) {
    const start = [x, 0.088, 0]
    const tip = [x + Math.sin(-spread) * -length, 0.088 + Math.cos(spread) * length, 0.008]
    const mid = [(start[0] + tip[0]) / 2, (start[1] + tip[1]) / 2, 0.006]
    parts.push(sweep([start, mid, tip], (t) => 0.0098 - 0.0018 * t, { segments: 8, ring: 10 }), ball(tip, 0.0082, [0, 0, 0], [10, 8]))
  }
  parts.push(sweep([[0.03, 0.03, 0.004], [0.052, 0.055, 0.012], [0.068, 0.078, 0.016]], (t) => 0.0125 - 0.003 * t, { segments: 8, ring: 10 }), ball([0.068, 0.078, 0.016], 0.0095, [0, 0, 0], [10, 8]))
  // Up the forearm, palm toward the front
  const y = new THREE.Vector3(...up).normalize()
  const z = new THREE.Vector3(0, 0, 1).addScaledVector(y, -y.z).normalize()
  const x = new THREE.Vector3().crossVectors(y, z)
  const place = new THREE.Matrix4().makeBasis(x, y, z).setPosition(...wrist)
  return parts.map((part) => part.applyMatrix4(place))
}

/** A leg in its jeans, hip to ankle through the knee. */
const leg = (hip, knee, ankle) =>
  sweep([hip, knee, ankle], (t) => 0.09 - 0.032 * smoothstep(t, 0, 0.5) + 0.004 * bump(t, 0, 0.66, 0, 0.1, 1) - 0.01 * smoothstep(t, 0.7, 1), { segments: 40, ring: 20 })

/** A trainer under an ankle, its toe turned out by `turn`: dark upper, white sole. */
function shoe(ankle, turn) {
  const place = new THREE.Matrix4().compose(new THREE.Vector3(ankle[0], 0, ankle[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, 0)), new THREE.Vector3(1, 1, 1))
  return {
    upper: [ball([0, 0.056, 0.045], [0.05, 0.048, 0.128]), ball([0, 0.07, -0.01], [0.048, 0.052, 0.07])].map((g) => g.applyMatrix4(place)),
    sole: [ball([0, 0.015, 0.045], [0.055, 0.015, 0.138])].map((g) => g.applyMatrix4(place)),
  }
}

/** Stubble on the neck: up under the jaw at the front, fading down toward the collar. */
function stubble(neck) {
  const position = neck.attributes.position
  const color = neck.attributes.color
  const skin = new THREE.Color(COLORS.skin)
  const beard = new THREE.Color(COLORS.beard)
  const mix = new THREE.Color()
  for (let i = 0; i < position.count; i++) {
    const amount = 0.45 * smoothstep(position.getY(i), 1.55, 1.63) * smoothstep(position.getZ(i), -0.03, 0.04)
    mix.copy(skin).lerp(beard, amount).toArray(color.array, i * 3)
  }
}

// --- The figure ---

/**
 * Builds the statue: a list of parts, each a geometry with its material and the colour of its ink
 * outline (null for none). Life size, feet on y = 0, facing +z; scale the group to taste.
 */
export function buildVogelsteller() {
  const { head, hair, eyes, ears } = carveHead()
  const toFigure = new THREE.Matrix4().compose(HEAD_AT, new THREE.Quaternion().setFromEuler(HEAD_TURN), new THREE.Vector3(HEAD, HEAD, HEAD))
  for (const part of [head, hair, eyes, ...ears]) part.applyMatrix4(toFigure)

  // Waving with his right hand (at -x): upper arm out and down, forearm up, hand by his head
  const rightShoulder = [-0.155, 1.448, -0.01]
  const rightElbow = [-0.433, 1.3, 0.087]
  const rightWrist = [-0.46, 1.565, 0.12]
  // His left hand in his jeans pocket
  const leftShoulder = [0.155, 1.448, -0.01]
  const leftElbow = [0.25, 1.17, -0.045]
  const leftWrist = [0.172, 0.975, 0.075]

  const sweater = [
    lathe(SWEATER, { rows: 56, ring: 48 }),
    rib([0, 1.54, -0.006], new THREE.Vector3(0, Math.cos(0.2), Math.sin(0.2)), 0.074, 0.014, [1, 1, 1]),
    ball([-0.178, 1.44, -0.008], 0.052),
    ball([0.178, 1.44, -0.008], 0.052),
    ...arm(rightShoulder, rightElbow, rightWrist),
    ...arm(leftShoulder, leftElbow, leftWrist),
  ]
  const forearm = new THREE.Vector3(...rightWrist).sub(new THREE.Vector3(...rightElbow))
  const neck = painted(sweep([[0, 1.49, -0.012], [0, 1.58, -0.01], [0, 1.67, -0.006]], (t) => 0.06 - 0.003 * t, { segments: 12, ring: 28 }), COLORS.skin)
  stubble(neck)
  const skin = [
    neck,
    ...ears.map((ear) => painted(ear, COLORS.skin)),
    ...wavingHand(step(rightWrist, forearm.toArray(), -0.01), forearm.toArray()).map((part) => painted(part, COLORS.skin)),
    painted(sweep([leftWrist, step(leftWrist, [-0.05, -0.2, 0.02], 0.08)], () => 0.027, { segments: 4, ring: 12 }), COLORS.skin),
  ]
  // Weight on his right leg, the left at ease, a little forward and turned out
  const rightAnkle = [-0.095, 0.085, -0.01]
  const leftAnkle = [0.14, 0.085, 0.035]
  const jeans = [lathe(SEAT, { rows: 24, ring: 40 }), leg([-0.085, 0.93, 0], [-0.09, 0.5, 0.005], rightAnkle), leg([0.085, 0.93, 0], [0.112, 0.51, 0.05], leftAnkle)]
  const shoes = [shoe(rightAnkle, -0.08), shoe(leftAnkle, 0.3)]

  const merged = (list) => {
    const one = mergeGeometries(list.map((g) => (g.attributes.uv ? g.deleteAttribute('uv') : g)))
    list.forEach((g) => g.dispose())
    return one
  }
  const faceMaterial = new THREE.MeshToonMaterial({ map: faceMap(), vertexColors: true, gradientMap: gradientMap() })
  const eyeMaterial = new THREE.MeshToonMaterial({ map: eyeMap(), gradientMap: gradientMap() })
  return {
    parts: [
      { geometry: head, material: faceMaterial, line: COLORS.skin },
      { geometry: hair, material: toon('#ffffff', { vertexColors: true }), line: COLORS.hair },
      { geometry: eyes, material: eyeMaterial, line: null },
      { geometry: merged(skin), material: toon('#ffffff', { vertexColors: true }), line: COLORS.skin },
      { geometry: merged(sweater), material: toon(COLORS.sweater), line: COLORS.sweater },
      { geometry: merged(jeans), material: toon(COLORS.denim), line: COLORS.denim },
      { geometry: merged(shoes.flatMap((s) => s.upper)), material: toon(COLORS.shoe), line: COLORS.shoe },
      { geometry: merged(shoes.flatMap((s) => s.sole)), material: toon(COLORS.sole), line: COLORS.sole },
    ],
    // Made here, so ours to free (toon() materials are shared and stay)
    own: [faceMaterial, eyeMaterial],
  }
}

/** Frees what buildVogelsteller made. */
export function disposeVogelsteller(figure) {
  for (const part of figure.parts) part.geometry.dispose()
  for (const material of figure.own) {
    material.map?.dispose()
    material.dispose()
  }
}
