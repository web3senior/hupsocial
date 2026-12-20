/** Waterfall scenery in local metres. The pool centre is (0, poolY, 0). */
import * as THREE from 'three'
import { beachKit } from './beachModels'
import { tint } from './sceneryModels'

const TAU = Math.PI * 2
const sides = [-1, 1]
export const POOL_RADIUS = 3.4
export const SPLASH_Z = -1.7

// Keep the flowers on separate pads so a frog always lands on an open leaf.
export const PADS = [
  [-1.72, 0.94, 0.5], [1.84, 0.92, 0.46], [-0.24, 1.94, 0.54],
  [-2.26, -0.32, 0.43], [2.05, -0.58, 0.43], [1.05, 2.14, 0.39],
  [-1.49, 2.06, 0.39, '#ff7899'], [2.46, 0.18, 0.31, '#ffafcf'],
  [-1.81, -1.31, 0.34, '#fff0bd'], [-0.02, 2.72, 0.29, '#ff94ad'],
  [1.62, -1.38, 0.31, '#ffe1a3'],
]

export const padLift = (index, time) => 0.032 + Math.sin(time * 1.3 + index * 1.9) * 0.009

export function ducklingPath(t) {
  const angle = t * 0.33 + 0.55
  const x = 1.08 * Math.cos(angle)
  const z = 0.16 + 0.54 * Math.sin(angle)
  return { x, z, turn: Math.atan2(-1.08 * Math.sin(angle), 0.54 * Math.cos(angle)) }
}

/** Draw pairs of tiny leaves once. The repeating tile is filtered down for
 * distant views, and the water shader groups the leaves into larger rafts. */
export function duckweedTexture() {
  const size = 512
  const pixels = new Uint8Array(size * size * 2)
  let seed = 41675
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  function leaf(x, y, angle, r) {
    const c = Math.cos(angle)
    const s = Math.sin(angle)
    const shade = 0.1 + random() * 0.9
    for (let j = Math.floor(y - r); j <= y + r; j++) {
      for (let i = Math.floor(x - r); i <= x + r; i++) {
        const u = (i - x) * c + (j - y) * s
        const v = (j - y) * c - (i - x) * s
        const distance = Math.sqrt(u * u + 2.4 * v * v)
        if (distance > r) continue
        const index = ((j + size) % size * size + (i + size) % size) * 2
        const alpha = Math.min(1, r - distance)
        pixels[index] = 255 * alpha
        pixels[index + 1] = 255 * shade * alpha
      }
    }
  }
  for (let k = 0; k < 1660; k++) {
    const x = random() * size
    const y = random() * size
    const angle = random() * TAU
    const r = 2.2 + random() * 4.7
    leaf(x, y, angle, r)
    leaf(x + 1.3 * r * Math.cos(angle), y + 1.3 * r * Math.sin(angle), angle + 1, r * 0.8)
  }
  const texture = new THREE.DataTexture(pixels, size, size, THREE.RGFormat)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

// A different outline for each stone. A dark wet base, an angled shoulder
// and a ragged cap of moss are part of the rock itself, so nothing flickers.
function stoneBuilder() {
  const positions = []
  const colors = []
  const faces = []
  const palette = ['#867671', '#a69a83', '#867e79', '#68696a', '#b5a589']
  const moss = ['#76a841', '#8ca941', '#5b973d', '#a2bc48']
  let id = 0
  function rock(x, bottom, z, width, top, depth, turn, green = true) {
    const n = ++id
    const base = positions.length / 3
    const sides = 9
    const stone = new THREE.Color(palette[n % palette.length])
    const cap = new THREE.Color(moss[n % moss.length])
    const paint = new THREE.Color()
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    const height = top - bottom
    const mossDepth = Math.min(0.18, height * 0.12)
    for (let j = 0; j < sides; j++) {
      const a = TAU * j / sides
      const r = 1 + 0.085 * Math.sin(3 * a + n * 2) + 0.069 * Math.sin(a * 2 - n)
      const dx = Math.cos(a) * width * r
      const dz = Math.sin(a) * depth * r
      const jut = 0.085 * Math.sin(2 * a + n)
      const drop = mossDepth * (1.1 + 0.62 * Math.cos(a * 3 + n))
      const cliff = height > 1.3
      const add = (radius, y, color, value) => {
        positions.push(x + radius * (c * dx - s * dz), y, z + radius * (s * dx + c * dz))
        paint.copy(color).multiplyScalar(value * (1 + jut)).toArray(colors, colors.length)
      }
      add(0.86, bottom, stone, 0.26)
      add(cliff ? 1.1 + jut : 1.02, bottom + height * (0.32 + jut), stone, 0.55)
      add((cliff ? 0.88 : 0.94) + jut, top - height * (0.31 + jut), stone, 0.88)
      add(0.84 + jut, top - drop, stone, 1.08)
      add(0.81 + jut, top - drop * 0.85, green ? cap : stone, green ? 0.66 : 1.08)
      add(0.61, top, green ? cap : stone, 1.2)
      const left = base + j * 6
      const right = base + ((j + 1) % sides) * 6
      for (let k = 0; k < 5; k++) {
        const a = left + k
        const b = right + k
        faces.push(a, a + 1, b, b, a + 1, b + 1)
      }
      faces.push(left + 5, base + sides * 6, right + 5)
    }
    positions.push(x, top, z)
    paint.copy(green ? cap : stone).multiplyScalar(1.33).toArray(colors, colors.length)
  }
  function finish() {
    const mesh = new THREE.BufferGeometry()
    mesh.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    mesh.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    mesh.setIndex(faces)
    mesh.computeVertexNormals()
    return mesh
  }
  return { rock, finish }
}

// Stagger shelves either side of the water, leaving the door behind it visible.
// Each row holds x, z, radius across, top and radius back from the face.
const LEDGES = [
  [-2.12, -3.98, 1.39, 5.52, 1.35], [2.06, -4.25, 1.52, 5.68, 1.59],
  [-3.02, -3.75, 1.16, 4.12, 1.28], [3.05, -4.02, 1.14, 4.63, 1.37],
  [-1.67, -3.05, 0.88, 3.74, 0.88], [1.75, -3.15, 0.89, 3.25, 1.02],
  [-3.31, -2.63, 1.03, 2.31, 1.03], [3.19, -2.55, 1.07, 1.96, 1.05],
  [-2.13, -2.6, 0.76, 1.55, 0.91], [2.39, -2.58, 0.94, 1.16, 0.96],
  [-1.83, -5.68, 1.09, 6.14, 1.27], [2.14, -5.96, 1.4, 6.31, 1.5],
]

/** A fan of arching, folded blades. Each blade has a sunlit midrib. */
function blades(kit, x, y, z, size, count) {
  const points = []
  const colors = []
  const faces = []
  const green = new THREE.Color()
  for (let i = 0; i < count; i++) {
    const a = i * 2.4 + x * 3
    const c = Math.cos(a)
    const s = Math.sin(a)
    const bend = 0.23 + 0.68 * i / count
    const length = size * (0.84 + 0.16 * Math.cos(i * 5 + z))
    green.set(['#76b53b', '#418d35', '#9aca4a', '#438f55'][i % 4])
    for (let row = 0; row <= 4; row++) {
      const t = row / 4
      const spread = length * t * bend
      const lift = length * (1.34 * t - (0.27 + bend * bend) * t * t)
      const width = (0.002 + 0.088 * Math.sin(t * Math.PI)) * length
      const start = points.length / 3
      for (const k of [-1, 0, 1]) {
        points.push(x + c * spread - s * k * width, y + lift + (k === 0 ? width * 0.51 : 0), z + s * spread + c * k * width)
        const light = (0.38 + 0.81 * t) * (k === 0 ? 1.27 : 0.91)
        colors.push(green.r * light, green.g * light, green.b * light)
      }
      if (row === 0) continue
      for (let j = start; j < start + 2; j++) faces.push(j - 3, j, j + 1, j + 1, j - 2, j - 3)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(points.length / 3 * 2), 2))
  geo.setIndex(faces)
  geo.computeVertexNormals()
  kit.parts.push(geo)
}

function vine({ link, put }, x, y, z, length) {
  const count = Math.ceil(length * 7)
  let from = [x, y - 0.095, z - 0.52]
  for (let i = 0; i <= count; i++) {
    const side = i % 2 ? -1 : 1
    const u = i / count
    const to = [x + 0.074 * Math.sin(5 * u + x * 5), y - length * u, z + 0.08 * Math.sin(u * 3.1)]
    link('#416631', from, to, 0.018)
    const size = 0.13 - u * 0.064
    put('bud', ['#97bd39', '#4b953f', '#72ae40'][i % 3], to[0] + side * size * 0.58, to[1] - size * 0.6, to[2], size * 0.75, size * 1.3, size * 0.4, -0.22, 0, side * 0.72)
    from = to
  }
}

function reeds(kit, x, y, z, size) {
  blades(kit, x, y - 0.07, z, size, 12)
  for (let i = -1; i <= 1; i++) {
    const dx = x + 0.19 * i
    const h = size * (0.96 + 0.22 * Math.cos(4 * x + 2 * i))
    kit.link('#80a337', [x + 0.08 * i, y - 0.09, z], [dx, y + h, z], 0.014)
    kit.put('rod', '#8d4724', dx, y + h, z, 0.037, 0.19, 0.037, 0, 0, -0.11 * i)
    kit.put('bud', '#e9b65a', dx + 0.01 * i, y + h + 0.098, z, 0.024, 0.047, 0.024)
  }
}

/** One painted stone mesh and one foliage mesh around the whole pool. */
export function marshBank(poolY) {
  const { rock, finish } = stoneBuilder()
  const kit = beachKit()
  const stones = []
  rock(0, -0.28, -4.38, 1.84, 5.63, 1.35, 0, false)
  LEDGES.forEach(([x, z, width, y, depth], i) => {
    rock(x, -0.43, z, width, y, depth, 0.13 * Math.sin(i))
    blades(kit, x, y - 0.03, z + depth * 0.2, i < 6 ? 0.84 : 0.59, 10)
    if (i < 6) {
      // Broken seams of rock projecting through the cliff face.
      const shelf = y * (0.58 + 0.09 * Math.cos(i * 3.8))
      rock(x, shelf - 0.64, z + depth * 0.67, width * 0.88, shelf, depth * 0.53, 0.1, false)
      rock(x + Math.sign(x) * 0.24, shelf - 0.22, z + depth * 0.85, width * 0.49, shelf + 0.17, depth * 0.36, -0.07)
      blades(kit, x + Math.sign(x) * 0.29, shelf + 0.11, z + depth * 0.97, 0.38, 7)
    }
    const strands = [2, 4, 1, 3, 3, 2, 1, 3, 2, 1, 3, 2][i]
    for (let k = 0; k < strands; k++) {
      const length = Math.min(y - 0.43, 0.6 + 0.35 * (1 + Math.cos(i * 2.8 + k * 1.6)))
      const shift = (k - (strands - 1) / 2) * 0.25 + 0.16 * Math.sin(i * 5)
      vine(kit, x + width * shift, y + 0.025, z + depth * (0.94 - 0.46 * shift * shift), length)
    }
  })
  // A low mineral rim under clusters of smaller stones. The centre-front
  // opening is the only gap, where the pool pours into the creek.
  for (let i = 0; i < 32; i++) {
    if (i === 8) continue
    const angle = TAU * i / 32
    const turn = Math.PI / 2 - angle
    const radius = POOL_RADIUS + 0.09 + Math.sin(2.4 * i) * 0.086
    const x = Math.cos(angle) * radius
    const z = Math.sin(angle) * radius
    const perch = [0, 2, 6, 10, 14, 16].includes(i)
    const top = poolY + 0.13 + (perch ? 0.13 : 0.08) * (1 + Math.sin(1.9 * i))
    const width = i === 7 || i === 9 ? 0.47 : 0.61 + 0.08 * Math.sin(3.2 * i)
    rock(x, -0.26, z, width, top, 0.49 + 0.09 * Math.cos(2.1 * i), turn, i % 4 !== 1)
    if (perch) stones.push({ x, y: top, z })
    if (z < -1.65) continue
    if (!perch && i % 3 !== 0) blades(kit, x, top - 0.05, z, 0.32 + 0.13 * Math.sin(i), 8)
    for (let j = 0; j < 3; j++) {
      const a = angle + (j - 1) * 0.069
      const r = radius + 0.41 + 0.12 * Math.cos(i * 4 + j)
      const size = 0.13 + 0.1 * (1 + Math.sin(i + j * 2.4))
      rock(Math.cos(a) * r, -0.12, Math.sin(a) * r, size, size * 1.17, size * 0.83, turn + j, j === 0)
    }
  }
  for (const side of sides) {
    for (const [x, z, size] of [[2.72, -1.28, 1.1], [2.87, 0.52, 0.79], [2.22, 1.96, 0.66]]) {
      reeds(kit, x * side, poolY, z + 0.08 * side, size + 0.065 * side)
    }
    for (let k = 0; k < 6; k++) {
      const a = k * 0.35 - 0.63
      const r = 3.89 + 0.06 * Math.sin(k)
      blades(kit, side * Math.cos(a) * r, 0.04, Math.sin(a) * r, 0.53 + 0.23 * Math.cos(k * 3.6), 9)
    }
  }
  return { rock: finish(), plants: kit.finish(), stones }
}

// A curled leaf with radial veins and a narrow notch. The centre stays level
// so the moving pad and the frog's feet share a single contact point.
export function lilyPad([, , radius, bloom], index) {
  const kit = beachKit()
  const points = [0, 0, 0]
  const faces = []
  const green = new THREE.Color(['#75ad39', '#96bd41', '#659c33'][index % 3])
  const colors = green.clone().multiplyScalar(0.52).toArray()
  const steps = 40
  for (let i = 0; i <= steps; i++) {
    const a = 0.135 + (TAU - 0.27) * i / steps
    const turn = Math.sin(a)
    const forward = Math.cos(a)
    const edge = 0.98 + 0.032 * Math.cos(a * 7) + 0.02 * Math.sin(a * 3)
    const vein = i % 5 === 0 ? 1.24 : 0.93
    const lift = 0.012 * (1 + Math.cos(a * 5 + index))
    const row = points.length / 3
    for (const [r, h, light] of [[0.35, 0, vein], [0.83, 0.008, vein * 0.87], [edge, lift, 1.26], [edge, lift - 0.028, 0.4]]) {
      points.push(turn * radius * r, h, forward * radius * r * 0.94)
      colors.push(green.r * light, green.g * light, green.b * light)
    }
    if (!i) continue
    faces.push(0, row - 4, row)
    for (let j = row; j < row + 3; j++) faces.push(j - 4, j - 3, j, j, j - 3, j + 1)
  }
  const pad = new THREE.BufferGeometry()
  pad.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  pad.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  pad.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(points.length / 3 * 2), 2))
  pad.setIndex(faces)
  pad.computeVertexNormals()
  kit.parts.push(pad)
  if (bloom) {
    for (let tier = 0; tier < 2; tier++) {
      const petals = tier ? 6 : 9
      for (let i = 0; i < petals; i++) {
        const a = i * TAU / petals + tier * 0.32
        const petal = new THREE.SphereGeometry(1, 7, 5)
        petal.scale(0.055, 0.027, tier ? 0.088 : 0.117)
        petal.rotateX(tier ? -0.98 : -0.43).translate(0, tier ? 0.1 : 0.071, tier ? 0.06 : 0.101).rotateY(a)
        kit.parts.push(tint(petal, tier ? '#fff1db' : bloom))
      }
    }
    kit.put('bud', '#ffbc25', 0, 0.132, 0, 0.057, 0.056, 0.057)
  }
  return kit.finish()
}

export const FROGS = [
  { skin: '#83cf37', spot: '#29804b', size: 0.55, perch: 0, facing: 0.56 },
  { skin: '#ffc73c', spot: '#df711e', size: 0.5, perch: 1, facing: -0.37 },
  { skin: '#32c69d', spot: '#176773', size: 0.57, perch: 2, facing: 0.21 },
  { skin: '#a5d539', spot: '#568628', size: 0.43, perch: 8, facing: -0.79 },
]

/** Painted tree frog, with the eyes, throat and folded legs free to animate. */
export function treeFrog({ skin, spot }) {
  const { put, parts, finish } = beachKit()
  const ink = '#32202a'
  const cream = '#fff2b7'
  put('ball', skin, 0, 0.124, -0.041, 0.184, 0.132, 0.196)
  put('ball', cream, 0, 0.092, 0.044, 0.14, 0.087, 0.125)
  put('ball', skin, 0, 0.206, 0.072, 0.217, 0.115, 0.159)
  put('ball', cream, 0, 0.169, 0.111, 0.181, 0.057, 0.121)
  const smile = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.113, 0.201, 0.202),
    new THREE.Vector3(0, 0.177, 0.232),
    new THREE.Vector3(0.113, 0.201, 0.202),
  ])
  parts.push(tint(new THREE.TubeGeometry(smile, 12, 0.006, 5), ink))
  for (const side of sides) {
    put('ball', skin, side * 0.121, 0.292, 0.093, 0.089, 0.094, 0.087)
    put('bud', spot, side * 0.036, 0.241, 0.223, 0.009)
    put('bud', '#ff9684', side * 0.155, 0.197, 0.18, 0.038, 0.018, 0.016, 0, side * 0.63)
    put('ball', skin, side * 0.138, 0.089, 0.094, 0.043, 0.084, 0.047, -0.36, 0, 0.19 * side)
    for (let j = -1; j <= 1; j++) {
      put('bud', skin, side * (0.15 + 0.03 * j), 0.021, 0.149, 0.016, 0.016, 0.057, 0, side * j * 0.57)
      put('bud', cream, side * (0.15 + 0.054 * j), 0.018, 0.197 - Math.abs(j) * 0.01, 0.019, 0.014, 0.019)
    }
    for (let i = 0; i < 3; i++) {
      put('bud', spot, side * (0.113 - i * 0.028), 0.23 + i * 0.012, -0.073 - i * 0.019, 0.016, 0.01, 0.024)
    }
  }
  put('bud', spot, 0, 0.319, 0.073, 0.035, 0.007, 0.033)
  const eye = beachKit()
  eye.put('ball', '#ffdd71', 0, 0, 0, 0.073, 0.075, 0.046)
  eye.put('ball', ink, 0, 0.005, 0.018, 0.059, 0.065, 0.044)
  eye.put('bud', '#ffffff', -0.018, 0.029, 0.058, 0.019)
  eye.put('bud', '#fff6db', 0.021, -0.016, 0.059, 0.008)
  const leg = beachKit()
  leg.put('ball', skin, 0.033, 0, -0.015, 0.084, 0.078, 0.132, 0.24, 0.13)
  leg.put('bud', spot, 0.079, 0.062, -0.018, 0.025, 0.013, 0.031, 0, 0, -0.44)
  leg.put('ball', skin, 0.057, -0.06, -0.052, 0.049, 0.034, 0.128, -0.08, -0.08)
  for (let i = 0; i < 3; i++) leg.put('bud', skin, 0.089 + i * 0.028, -0.071, -0.117 + i * 0.019, 0.021, 0.018, 0.062, 0, -0.44 - i * 0.33)
  return { body: finish(), eye: eye.finish(), leg: leg.finish() }
}
