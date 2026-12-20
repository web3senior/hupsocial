/**
 * @file components/island/petFigure.js
 * @description Shared toon models for Penny's shop, the pen and players' pets.
 * Each breed's look (config/islandPets.js) sets its proportions and colours. The seal
 * uses the same rig with two front flippers and a tail fan. Pets.jsx poses the parts.
 *
 * The frame: +z ahead, y up, metres, before the breed's `size` scales the whole dog.
 */

import * as THREE from 'three'
import { model, piece } from './modelPieces'

// --- Measurements, for a breed ---

/**
 * Where a breed's body hangs from and its legs, neck and tail attach (a golden retriever's at legs
 * 1, body 1, girth 1): what posePet and the rig need.
 */
export function petDims(look) {
  if (look.kind === 'seal') return sealDims(look)
  const legs = look.legs ?? 1
  const body = look.body ?? 1
  const girth = look.girth ?? 1
  const legLength = 0.4 * legs
  const toShoulders = 0.48 * body
  const across = 0.095 * girth
  return {
    hipsY: 0.04 + legLength,
    toShoulders,
    legLength,
    legRoots: [
      { side: -1, front: true, at: [-across, -0.03, toShoulders] },
      { side: 1, front: true, at: [across, -0.03, toShoulders] },
      { side: -1, front: false, at: [-across, -0.02, 0.02] },
      { side: 1, front: false, at: [across, -0.02, 0.02] },
    ],
    neck: [0, 0.15 * girth, toShoulders + 0.12],
    tailRoot: [0, 0.07 * girth, -0.1],
    // How high its name tag and speech bubbles float, before its size
    top: 0.75 + legLength + 0.15 * girth,
  }
}

/** A seal's measurements: lying on its belly, front flippers out to the sides, no hind legs. */
function sealDims(look) {
  const girth = look.girth ?? 1
  const toShoulders = 0.48 * (look.body ?? 1)
  const legLength = 0.1
  return {
    hipsY: 0.17 * girth,
    toShoulders,
    legLength,
    legRoots: [
      { side: -1, front: true, at: [-0.17 * girth, -0.08, toShoulders - 0.06] },
      { side: 1, front: true, at: [0.17 * girth, -0.08, toShoulders - 0.06] },
    ],
    neck: [0, 0.12 * girth, toShoulders + 0.12],
    tailRoot: [0, -0.03, -0.12],
    top: 0.75 + 0.15 * girth,
    seal: true,
  }
}

// --- Sculpted parts ---

const built = new Map()
const SIDES = [-1, 1]
const PUPIL = '#18131e'
const GOLD = '#ffc54b'
const EYE_Y = 0.116

// A rounded profile swept along a path in the y/z plane. Each row gives the centre
// (y, z), width, optional depth and colour. Tapering the ends closes the silhouette.
// Shared vertices around each ring keep the normals smooth, even round a curled tail.
function sweep(color, rows, segments = 12) {
  const shape = new THREE.BufferGeometry()
  const positions = []
  const colors = []
  const indices = []
  const paint = new THREE.Color()
  rows.forEach(([y, z, width, depth = width, tint = color], i) => {
    const prev = rows[Math.max(0, i - 1)]
    const next = rows[Math.min(rows.length - 1, i + 1)]
    const angle = Math.atan2(next[1] - prev[1], next[0] - prev[0])
    paint.set(tint)
    for (let j = 0; j < segments; j++) {
      const a = 2 * Math.PI * j / segments
      const r = Math.cos(a) * depth
      positions.push(Math.sin(a) * width, y - Math.sin(angle) * r, z + Math.cos(angle) * r)
      colors.push(paint.r, paint.g, paint.b)
      if (!i) continue
      const first = (i - 1) * segments
      const u = first + j
      const v = first + (j + 1) % segments
      indices.push(u, v, u + segments, v, v + segments, u + segments)
    }
  })
  shape.setIndex(indices)
  shape.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  shape.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  // Match the attributes of modelPieces when merging into a single draw call.
  shape.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(rows.length * segments * 2), 2))
  shape.computeVertexNormals()
  return shape
}

// Close-fitting patches of fur. Bend a small disk round the underlying ellipsoid,
// so spots and masks follow its surface instead of sticking out like bumps.
function patch(color, center, radii, longitude, latitude, width, height) {
  const disk = new THREE.RingGeometry(0, 1, 16, 3)
  const { position } = disk.attributes
  const paint = new THREE.Color(color)
  const colors = []
  for (let i = 0; i < position.count; i++) {
    const lon = longitude + position.getX(i) * width
    const lat = latitude + position.getY(i) * height
    const ring = Math.cos(lat)
    position.setXYZ(i,
      center[0] + Math.sin(lon) * ring * (radii[0] + 0.003),
      center[1] + Math.sin(lat) * (radii[1] + 0.003),
      center[2] + Math.cos(lon) * ring * (radii[2] + 0.003),
    )
    colors.push(paint.r, paint.g, paint.b)
  }
  disk.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  disk.computeVertexNormals()
  return disk
}

// One lightweight mesh for both eyes. Its local origin lies on the blink axis.
function eyesOf(look, spacing, z, size = 1) {
  const iris = look.eyes ?? '#844421'
  const eyes = []
  for (const s of SIDES) {
    const layers = [
      piece('bead', PUPIL, [0, 0, 0], [0.031, 0.037, 0.022]),
      piece('bead', iris, [0, -0.003, 0.008], [0.026, 0.03, 0.018]),
      piece('bead', PUPIL, [0, 0.002, 0.014], [0.021, 0.025, 0.015]),
      piece('bud', '#fffefa', [-0.009, 0.014, 0.027], 0.0095),
      piece('bud', '#fff5db', [0.011, -0.012, 0.025], 0.0045),
    ]
    for (const part of layers) eyes.push(part.scale(size, size, size).translate(s * spacing, 0, z))
  }
  return model([], eyes)
}

function dogEars(id, look, inked, plain) {
  const { ears, dark, poms } = look
  for (const s of SIDES) {
    const color = id === 'dalmatian' && s < 0 ? look.mark : dark
    if (ears === 'prick' || ears === 'bat') {
      const bat = ears === 'bat'
      const h = id === 'shepherd' ? 0.205 : bat ? 0.184 : 0.15
      const w = bat ? 0.077 : 0.059
      const angle = -s * (id === 'frenchie' ? 0.23 : bat ? 0.51 : 0.28)
      const place = (part) => part.rotateZ(angle).translate(s * 0.095, 0.17, 0.006)
      // Broad, rounded Frenchie ears and narrower pointed spitz ears.
      const tip = id === 'frenchie' ? 0.7 : bat ? 0.48 : 0.26
      inked.push(place(sweep(color, [
        [-0.04, 0, 0], [0, 0, w * 0.85, 0.042], [h * 0.38, 0, w, 0.041],
        [h * 0.74, 0, w * (0.32 + tip * 0.65), 0.029], [h * 0.93, 0, w * tip, 0.015], [h, 0, 0],
      ])))
      plain.push(place(sweep(id === 'shepherd' ? '#b67561' : '#f79593', [
        [0.005, 0.037, 0], [h * 0.33, 0.034, w * 0.68, 0.012],
        [h * 0.68, 0.028, w * (0.23 + tip * 0.42), 0.009], [h * 0.91, 0.018, 0],
      ])))
    } else if (ears === 'fold') {
      inked.push(sweep(color, [
        [0.145, 0, 0.052], [0.209, 0.01, 0.068, 0.042], [0.23, 0.05, 0.054, 0.034],
        [0.205, 0.095, 0.049, 0.025], [0.142, 0.128, 0],
      ]).rotateZ(-s * 0.22).translate(s * 0.093, 0, 0))
    } else {
      const long = ears === 'long'
      const drop = long ? 0.29 : id === 'greatdane' ? 0.215 : 0.19
      const width = poms ? 0.079 : long ? 0.059 : 0.043
      const ear = sweep(color, [
        [-drop, 0, 0], [-drop * 0.92, 0, width * 0.83, 0.067],
        [-drop * 0.65, 0, width, 0.092], [-drop * 0.31, 0, 0.044, 0.085],
        [-0.009, 0, 0.052, 0.068], [0.032, 0, 0],
      ]).rotateX(0.13).rotateZ(s * 0.22).translate(s * 0.142, 0.194, 0.01)
      inked.push(ear)
      if (poms) {
        for (const z of [-0.036, 0.033]) inked.push(piece('bead', color, [s * 0.198, -0.038, z], [0.069, 0.085, 0.07]))
      }
      if (id === 'dalmatian' && s > 0) {
        plain.push(piece('ball', look.mark, [0.19, 0.081, 0.065], [0.023, 0.029, 0.025]))
      }
    }
  }
}

function dogHead(id, look) {
  const { coat, dark, light, mark, pattern, snout = 1 } = look
  const flat = snout < 0.5
  const mask = pattern === 'mask' && mark !== light
  const muzzle = mask ? mark : id === 'shepherd' ? dark : light
  const center = [0, 0.092, 0.024]
  const radii = [flat ? 0.184 : 0.17, 0.157, 0.155]
  const inked = [piece('ball', coat, center, radii)]
  const plain = []
  dogEars(id, look, inked, plain)
  const blaze = ['corgi', 'beagle', 'collie', 'bernese'].includes(id)
  if (blaze) {
    plain.push(piece('ball', light, [0, 0.151, 0.139], [0.034, 0.095, 0.03], [-0.49, 0, 0]))
  }
  if (id === 'dalmatian') {
    plain.push(
      patch(mark, center, radii, -0.56, 0.22, 0.4, 0.42),
      patch(mark, center, radii, 0.39, 0.81, 0.22, 0.15),
      patch(mark, center, radii, 0.79, 0.59, 0.13, 0.11),
    )
  }
  if (look.poms) {
    for (const x of [-0.086, 0, 0.086]) inked.push(piece('bead', coat, [x, x ? 0.217 : 0.25, 0.014], [0.091, 0.079, 0.116]))
  }

  const noseZ = 0.179 + 0.101 * snout
  const padZ = noseZ - 0.031
  const width = flat || id === 'greatdane' ? 0.049 : 0.041
  const shiba = id === 'shiba'
  const brows = pattern === 'tricolor' ? mark : shiba || id === 'husky' || id === 'shepherd' ? light : dark
  for (const s of SIDES) {
    if (mask || id === 'husky') {
      plain.push(piece('ball', mark, [s * 0.074, 0.087, 0.123], [0.075, 0.092, 0.047], [0, s * 0.3, -s * 0.25]))
    }
    if (shiba || blaze || id === 'husky' || id === 'samoyed' || id === 'chihuahua') {
      plain.push(piece('ball', light, [s * 0.075, 0.03, 0.106], [0.084, 0.064, 0.057], [0, s * 0.35, s * 0.29]))
    }
    if (pattern === 'tricolor') plain.push(piece('ball', mark, [s * 0.122, 0.055, 0.096], [0.046, 0.034, 0.045]))
    if (look.fluff) {
      inked.push(piece('ball', coat, [s * 0.133, 0.044, 0.021], [0.04 + 0.022 * look.fluff, 0.083, 0.09], [0, 0, s * 0.53]))
    }
    if (!mask && id !== 'dalmatian') {
      plain.push(piece('bead', brows, [s * 0.078, 0.17, 0.133], [0.025, 0.012, 0.014], [0, s * 0.48, -s * 0.2]))
    }
  }
  if (flat) {
    for (const y of [0.177, 0.201]) plain.push(piece('bud', dark, [0, y, 0.164 - (y - 0.17)], [0.037, 0.005, 0.006]))
  }

  // Rounded jowls overlap the upper edge of the smile. The nose and tongue
  // follow the breed's muzzle length, as does the ball when playing fetch.
  inked.push(piece('ball', mask ? mark : coat, [0, 0.047, (0.107 + padZ) / 2], [width * 1.83, 0.063, (padZ - 0.107) / 2 + 0.034]))
  plain.push(
    piece('bead', '#391e29', [0, -0.002, padZ], [width * 1.45, 0.043, 0.033]),
    piece('bead', '#ff8190', [0, -0.031, padZ + 0.021], [0.032, 0.038, 0.016], [-0.37, 0, 0]),
    piece('bud', '#ce526b', [0, -0.026, padZ + 0.038], [0.0025, 0.017, 0.0025], [-0.37, 0, 0]),
    ...SIDES.map((s) => piece('ball', muzzle, [s * width * 0.78, 0.029, padZ], [width * 1.17, 0.044, 0.046])),
    piece('ball', look.nose ?? PUPIL, [0, 0.063, noseZ + 0.004], [0.043, 0.029, 0.027]),
    piece('bud', '#8e8187', [-0.01, 0.078, noseZ + 0.025], [0.014, 0.005, 0.005]),
  )
  const eyeSize = flat || id === 'chihuahua' ? 1.13 : 1
  const eyes = eyesOf(look, 0.077, 0.165, eyeSize)
  return { head: model(inked, plain), eyes, eyeY: EYE_Y, mouth: [0, -0.03, noseZ + 0.018] }
}

// Collar and hanging gold medallion. Both sit on the sloping front of the neck.
function collarOf(look, dims) {
  const g = look.girth ?? 1
  const seal = Boolean(dims.seal)
  const radius = (seal ? 0.175 : 0.165) * g
  const y = (seal ? 0.059 : 0.098) * g
  const z = dims.toShoulders + (seal ? 0.085 : 0.067)
  const tilt = seal ? 1.04 : 0.78
  const tagY = y - Math.sin(tilt) * radius - 0.038
  const tagZ = z + Math.cos(tilt) * radius + 0.035
  return [
    piece('band', look.collar, [0, y, z], [radius, 0.173, radius], [tilt, 0, 0]),
    piece('bud', GOLD, [0, tagY + 0.033, tagZ - 0.013], [0.015, 0.033, 0.013], [-0.8, 0, 0]),
    piece('rod', GOLD, [0, tagY, tagZ], [0.038, 0.014, 0.038], [Math.PI / 2, 0, 0]),
    piece('bud', '#fff4bd', [0, tagY, tagZ + 0.008], [0.013, 0.02, 0.005]),
  ]
}

function dogBody({ id, look }, dims) {
  const { coat, light, mark, girth: g = 1, body = 1, fluff = 0, pattern } = look
  const T = dims.toShoulders
  const center = [0, 0, T / 2]
  const radii = [0.178 * g, 0.17 * g, 0.36 * body]
  const inked = [
    piece('ball', coat, center, radii),
    piece('ball', coat, [0, 0, 0.018], [0.163 * g, 0.172 * g, 0.166]),
    piece('ball', coat, [0, 0.026, T - 0.033], [0.18 * g, 0.192 * g, 0.18]),
    piece('ball', coat, [0, 0.104 * g, T + 0.058], [0.156 * g, 0.196 * g, 0.163], [0.69, 0, 0]),
  ]
  const plain = [
    piece('ball', light, [0, -0.097 * g, T / 2], [0.135 * g, 0.085 * g, 0.27 * body]),
    piece('ball', light, [0, -0.044 * g, T + 0.06], [0.136 * g, 0.154 * g, 0.108], [0.4, 0, 0]),
    ...collarOf(look, dims),
  ]
  if (pattern === 'saddle') {
    plain.push(piece('ball', mark, [0, 0.054 * g, T / 2 - 0.026], [0.183 * g, 0.134 * g, 0.307]))
  }
  if (pattern === 'spots') {
    for (const s of SIDES) {
      for (const [lon, lat, size] of [[0.94, 0.46, 1], [1.32, 0.09, 0.7], [1.46, 0.79, 0.75], [1.75, 0.28, 1], [2.03, -0.12, 0.67], [2.15, 0.58, 0.8], [1.7, 1.27, 0.82]]) {
        plain.push(patch(mark, center, radii, s * lon, lat, 0.124 * size / Math.cos(lat), 0.23 * size))
      }
      plain.push(piece('ball', mark, [s * 0.16, 0.07, T - 0.008], [0.023, 0.04, 0.033]))
    }
  }
  if (fluff || look.poms) {
    const fur = id === 'collie' || id === 'bernese' ? light : coat
    for (const s of SIDES) {
      inked.push(piece('ball', fur, [s * 0.112 * g, 0.045, T + 0.002], [0.097 * g, 0.15 + fluff * 0.034, 0.136], [0.31, 0, s * 0.28]))
      plain.push(piece('ball', light, [s * 0.06, -0.07, T + 0.076], [0.075, 0.133, 0.086], [0.36, 0, -s * 0.45]))
    }
    if (look.poms) inked.push(piece('ball', coat, [0, 0.021, 0.002], [0.164, 0.185, 0.161]))
  }
  return model(inked, plain)
}

function dogTail({ id, look }) {
  const { coat, light, tail } = look
  const tip = ['beagle', 'collie', 'corgi', 'bernese', 'husky', 'shiba'].includes(id) ? light : coat
  switch (tail) {
    case 'curl': {
      const curl = sweep(coat, [
        [-0.015, 0.056, 0], [0.015, -0.014, 0.048], [0.033, -0.07, 0.055],
        [0.062, -0.104, 0.061], [0.104, -0.122, 0.063], [0.15, -0.121, 0.063],
        [0.189, -0.103, 0.063], [0.218, -0.069, 0.063], [0.231, -0.03, 0.061, 0.061, tip],
        [0.226, 0.01, 0.057, 0.057, tip], [0.211, 0.037, 0.048, 0.048, tip],
        [0.18, 0.052, 0.037, 0.037, tip], [0.158, 0.052, 0.025, 0.025, tip], [0.137, 0.037, 0, 0, tip],
      ])
      const scale = id === 'pug' ? 0.65 : id === 'husky' || id === 'samoyed' ? 1.18 : 1
      return model([curl.scale(scale, scale, scale)])
    }
    case 'stub':
      return model([piece('ball', tip, [0, 0.026, -0.045], [0.06, 0.055, 0.072])])
    case 'pom':
      return model([
        sweep(coat, [[0, 0.038, 0], [0, 0, 0.022], [0.079, -0.104, 0.019], [0.19, -0.147, 0]]),
        piece('ball', coat, [0, 0.18, -0.147], 0.081),
      ])
    case 'plume':
      return model([sweep(coat, [
        [-0.01, 0.06, 0], [0, 0, 0.04], [0.018, -0.065, 0.055, 0.067],
        [0.031, -0.133, 0.069, 0.083], [0.054, -0.198, 0.071, 0.089],
        [0.094, -0.263, 0.059, 0.075], [0.154, -0.317, 0.049, 0.058, tip],
        [0.217, -0.345, 0.028, 0.03, tip], [0.293, -0.357, 0, 0, tip],
      ])])
    default: {
      const r = tail === 'otter' ? 0.05 : 0.031
      return model([sweep(coat, [
        [0, 0.048, 0], [0, 0, r], [0.036, -0.14, r * 0.89], [0.091, -0.25, r * 0.68],
        [0.143, -0.31, r * 0.55, r * 0.55, tip], [0.21, -0.36, 0, 0, tip],
      ], 8)])
    }
  }
}

// The paw rests at ground level even on short-legged breeds.
function dogLeg(look, dims) {
  const { coat, light, socks = coat, girth: g = 1, pattern, mark } = look
  const L = dims.legLength
  const r = (look.poms ? 0.046 : 0.062) * g
  const paw = socks === coat ? light : socks
  const upper = pattern === 'tricolor' ? mark : coat
  const inked = [
    sweep(coat, [
      [-L + 0.002, 0.007, 0, 0, socks], [-L + 0.027, 0.005, r * 0.78, r * 0.78, socks],
      [-L * 0.56, 0, r * 0.8, r * 0.84, socks], [-L * 0.49, 0, r * 0.88, r * 0.95, upper],
      [-L * 0.24, 0.008, r * 1.13, r * 1.35, upper], [0, 0, r * 1.32, r * 1.54], [0.088, 0, 0],
    ], 10),
    piece('bead', paw, [0, -L + 0.025, 0.026], [0.063 * g, 0.036, 0.065 * g]),
  ]
  const pad = '#77484c'
  const plain = [piece('bud', pad, [0, -L - 0.009, 0.031], [0.034, 0.006, 0.027])]
  for (const toe of [-1, 0, 1]) {
    const x = toe * 0.037 * g
    const z = (toe ? 0.077 : 0.089) * g
    inked.push(piece('bud', paw, [x, -L + 0.016, z], [0.027 * g, 0.027, 0.035]))
    plain.push(piece('bud', pad, [x, -L - 0.009, z], [0.014 * g, 0.006, 0.014]))
  }
  if (look.poms) inked.push(piece('bead', coat, [0, -L + 0.093, 0.008], [0.07, 0.078, 0.07]))
  if (pattern === 'spots') plain.push(piece('ball', mark, [0, -L * 0.39, 0.058], [0.022, 0.026, 0.015]))
  return model(inked, plain)
}

// --- Harbour seal ---

function sealParts(look, dims) {
  const { coat, dark, light, girth: g = 1 } = look
  const T = dims.toShoulders
  const center = [0, 0, T * 0.42]
  const radii = [0.215 * g, 0.17 * g, 0.514]
  const markings = [
    piece('ball', light, [0, -0.07 * g, T * 0.47], [0.19 * g, 0.102 * g, 0.454]),
    ...collarOf(look, dims),
  ]
  const face = []
  for (const s of SIDES) {
    for (const [lon, lat, size] of [[1.14, 0.33, 1], [1.32, 0.74, 0.71], [1.62, 0.4, 0.8], [1.7, 1.03, 1], [1.96, 0.17, 0.63], [2.18, 0.66, 0.87], [2.38, 0.36, 0.5]]) {
      markings.push(patch(dark, center, radii, s * lon, lat, 0.102 * size, 0.16 * size))
    }
    face.push(
      piece('ball', light, [s * 0.048, 0.021, 0.183], [0.074, 0.058, 0.056]),
      piece('ball', '#ce908b', [s * 0.124, 0.038, 0.153], [0.031, 0.014, 0.012], [0, s * 0.64, 0]),
    )
    for (let i = -1; i <= 1; i++) {
      const y = 0.018 + i * 0.014
      face.push(
        piece('bud', '#625d60', [s * 0.071, y, 0.234], 0.005),
        sweep('#fff1d2', [[0, 0, 0.003], [0, 0.086, 0.0025], [i * 0.025 - 0.009, 0.155, 0]], 5)
          .rotateY(s * 1.71).translate(s * 0.074, y, 0.232),
      )
    }
  }
  face.push(
    piece('ball', look.nose, [0, 0.062, 0.231], [0.04, 0.025, 0.024]),
    piece('bud', '#aa9490', [-0.009, 0.074, 0.25], [0.013, 0.005, 0.004]),
    piece('ball', '#452735', [0, -0.012, 0.195], [0.05, 0.035, 0.026]),
    piece('ball', '#ff8594', [0, -0.036, 0.21], [0.026, 0.022, 0.012]),
  )
  const body = model([
    piece('ball', coat, center, radii),
    piece('ball', coat, [0, 0.018, T - 0.015], [0.198 * g, 0.181 * g, 0.207]),
  ], markings)
  const head = model([piece('ball', coat, [0, 0.076, 0.043], [0.192, 0.169, 0.174])], face)
  const tail = model([
    piece('ball', coat, [0, 0, -0.122], [0.12 * g, 0.087 * g, 0.205]),
    ...SIDES.map((s) => sweep(dark, [
      [0, -0.174, 0], [0, -0.238, 0.046, 0.034], [0.01, -0.36, 0.084, 0.029],
      [0.032, -0.437, 0.064, 0.021], [0.066, -0.472, 0],
    ]).rotateY(s * 0.29)),
  ])
  const leg = model([sweep(coat, [
    [0.044, -0.054, 0], [0, 0, 0.066, 0.052], [-0.067, 0.08, 0.068, 0.036, dark],
    [-0.083, 0.167, 0.084, 0.025, dark], [-0.081, 0.239, 0.057, 0.022, dark], [-0.071, 0.266, 0, 0, dark],
  ])])
  return { body, head, eyes: eyesOf(look, 0.089, 0.197, 1.29), eyeY: EYE_Y, mouth: [0, -0.034, 0.256], tail, leg }
}

// All pets carry the same tennis ball. Only transforms change while playing.
const ball = model([piece('ball', '#d7ef4a', [0, 0, 0], 0.055)], [piece('ring', '#ffffff', [0, 0, 0], [0.056, 0.4, 0.056], [0, 0, Math.PI / 2])])

/** Parts are shared by every pet of a breed, including the ones in Penny's shop. */
export function petParts(breed) {
  if (built.has(breed.id)) return built.get(breed.id)
  const { id, look } = breed
  const dims = petDims(look)
  const figure = dims.seal ? sealParts(look, dims) : {
    ...dogHead(id, look),
    body: dogBody(breed, dims),
    tail: dogTail(breed),
    leg: dogLeg(look, dims),
  }
  const parts = { ...figure, ball, dims }
  built.set(id, parts)
  return parts
}

/** The ink its outline is drawn in: a dark shade of its own coat. */
export const petInk = (breed) => {
  const hex = breed.look.dark ?? breed.look.coat
  const value = parseInt(hex.slice(1), 16)
  const shade = (shift) => Math.round(((value >> shift) & 255) * 0.42)
  return `#${[16, 8, 0].map((shift) => shade(shift).toString(16).padStart(2, '0')).join('')}`
}

let kennel = null

/** A wooden kennel with a red roof and an arched door, in its own frame (+z out of the door). */
export function kennelModel() {
  if (kennel) return kennel
  const wood = '#d9a066'
  const plank = '#c48b52'
  const roof = '#c94f4a'
  kennel = model(
    [
      piece('box', wood, [0, 0.42, 0], [1.2, 0.84, 1.3]),
      // The gables: a square turned on its corner, its upper half above the walls
      piece('box', wood, [0, 0.84, 0], [0.85, 0.85, 1.28], [0, 0, Math.PI / 4]),
      piece('box', roof, [0.33, 1.18, 0], [0.98, 0.07, 1.46], [0, 0, -Math.PI / 4]),
      piece('box', roof, [-0.33, 1.18, 0], [0.98, 0.07, 1.46], [0, 0, Math.PI / 4]),
    ],
    [
      // Planks along the walls, a ridge on the roof, and the dark arched door
      ...[0.2, 0.42, 0.64].flatMap((y) => [-1, 1].map((side) => piece('box', plank, [side * 0.605, y, 0], [0.012, 0.03, 1.28]))),
      piece('box', '#a8403c', [0, 1.5, 0], [0.09, 0.09, 1.5], [0, 0, Math.PI / 4]),
      piece('box', '#3a2418', [0, 0.28, 0.655], [0.5, 0.56, 0.02]),
      piece('ball', '#3a2418', [0, 0.56, 0.655], [0.25, 0.25, 0.012]),
    ],
  )
  return kennel
}
