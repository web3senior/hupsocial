/**
 * The islanders' portraits. Coordinates here are in millimetres relative to
 * the head pivot. Vertex colours let all the small features share one draw
 * per moving part, including both eyes together.
 */

import * as THREE from 'three'
import { toon } from './toon'
import { skinMaterial } from './islanderBody'

const TAU = Math.PI * 2
const { smoothstep, lerp } = THREE.MathUtils
const quiet = { line: false, cast: false }
const paint = (hex) => new THREE.Color(hex)
const glint = paint('#ffffff').multiplyScalar(1.7)
const liner = paint('#251a26')
const blush = paint('#ef7363')
const light = paint('#ffdaa4')

// u goes from left to right, v from bottom to top. Wrap the last column
// back to the first on closed surfaces so the normals meet at the seam.
function surface(columns, rows, sample, wrap = false) {
  const width = wrap ? columns : columns + 1
  const positions = []
  const colors = []
  const faces = []
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i < width; i++) {
      const [x, y, z, color] = sample(i / columns, j / rows)
      positions.push(x / 1000, y / 1000, z / 1000)
      colors.push(color.r, color.g, color.b)
      if (j === rows || i === columns) continue
      const a = j * width + i
      const b = j * width + (i + 1) % width
      faces.push(a, b, a + width, b, b + width, a + width)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(faces)
  geo.computeVertexNormals()
  return geo
}

const bell = (value, width) => Math.exp(-((value / width) ** 2))

// Keep the cheekbones broad, taper below the ears and carry the chin forward.
function profile(y, [rx, ry, rz], woman) {
  const r = Math.sqrt(Math.max(0, 1 - (y / ry) ** 2))
  if (woman) {
    const jaw = smoothstep(-y, 3, ry)
    return [rx * r * (0.97 - 0.24 * jaw), rz * r * (1 - 0.16 * jaw), jaw * 56]
  }
  const jaw = smoothstep(-y, 14, ry)
  return [rx * r * (0.97 - jaw * 0.1), rz * r * (1 - 0.09 * jaw), jaw * 50]
}

// The same surface is sampled when fitting makeup, glasses and freckles.
function contours(x, y) {
  const u = Math.abs(x)
  const bridge = 6.5 * bell(x, 10) * bell(y + 9, 25)
  const nose = 11 * bell(x, 9.5) * bell(y + 23, 9) + 4 * bell(u - 9, 6) * bell(y + 26, 7)
  const cheek = 4 * bell(u - 47, 28) * bell(y + 22, 18)
  const socket = 4.5 * bell(u - 36, 20) * bell(y - 8, 14)
  const chin = 3 * bell(x, 28) * bell(y + 77, 16)
  return bridge + nose + cheek - socket + chin
}

function portrait({ head, look, size, mesh }) {
  const { woman, beard } = look
  const [rx, ry] = size
  const skin = paint(look.skin)
  const hair = paint(look.hairColor)
  const brow = hair.clone().lerp(liner, woman ? 0.78 : 0.52).multiplyScalar(woman ? 0.48 : 0.52)
  const depth = (x, y) => {
    const [w, d, offset] = profile(y, size, woman)
    const front = Math.sqrt(Math.max(0, 1 - (x / w) ** 2))
    return offset + d * front + contours(x, y) * smoothstep(front, 0.12, 0.64)
  }

  mesh(head, surface(84, 62, (u, v) => {
    // Concentrate the extra vertices along the nose and mouth.
    const angle = TAU * u - 0.65 * Math.sin(TAU * u)
    const latitude = (v - 0.5) * Math.PI
    const y = ry * Math.sin(latitude - 0.26 * Math.sin(2 * latitude))
    const [w, d, offset] = profile(y, size, woman)
    const x = w * Math.sin(angle)
    const front = Math.cos(angle)
    const z = offset + d * front + contours(x, y) * smoothstep(front, 0.12, 0.64)
    const cheek = bell(Math.abs(x) - 53, 23) * bell(y + 22, 14)
    const color = skin.clone().lerp(blush, z > 0 ? cheek * 0.34 : 0)
    if (front > 0) {
      const lid = (woman ? 1 : 0.52) * bell(Math.abs(x) - 38, 21) * bell(y - 19, 9)
      const nostril = bell(Math.abs(x) - 7.5, 3.2) * bell(y + 29, 2.4)
      const lip = bell(x, 16) * bell(y + 61, 5)
      color.lerp(blush, 0.21 * lid + 0.12 * bell(x, 13) * bell(y + 26, 10))
      color.multiplyScalar(1 - 0.34 * lid - 0.47 * nostril - 0.12 * lip)
    }
    const chin = woman ? 14 * smoothstep(-y, 60, ry) : 0
    return [x, y + chin, z, color.multiplyScalar(0.8 + 0.2 * smoothstep(y, -104, -47))]
  }, true), { ink: look.skin }, skinMaterial(look, '#ffffff'))

  const dot = (parent, x, y, z, w, h, d, color) => {
    const ball = new THREE.SphereGeometry(1, 12, 8)
    const colors = []
    for (let i = 0; i < ball.attributes.position.count; i++) {
      const t = ball.attributes.position.getY(i) * 0.5 + 0.5
      const c = Array.isArray(color) ? color[0].clone().lerp(color[1], t) : color
      colors.push(c.r, c.g, c.b)
    }
    ball.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    ball.scale(w / 1000, h / 1000, d / 1000)
    ball.translate(x / 1000, y / 1000, z / 1000)
    mesh(parent, ball)
  }

  // Draw a ribbon against the curvature of the cheeks or forehead.
  const strip = (parent, left, right, edges, color, lift, pivot = 0) => {
    mesh(parent, surface(18, 3, (u, v) => {
      const x = lerp(left, right, u)
      const [bottom, top] = edges(2 * u - 1)
      const y = lerp(bottom, top, v)
      return [x, y - pivot, depth(x, y) + lift, color]
    }))
  }
  const eyes = new THREE.Group()
  eyes.position.y = 0.008
  head.add(eyes)
  const lids = new THREE.Group()
  lids.visible = false
  head.add(lids)
  const glasses = look.wear?.face
  const visible = look.shades !== 'on' && (!glasses || glasses.clear)
  const iris = paint(look.eyes)
  const ear = skin.clone().lerp(blush, 0.3).multiplyScalar(0.78)
  const freckles = skin.clone().multiplyScalar(0.43)
  for (const side of [-1, 1]) {
    const ex = side * (rx - 1)
    dot(head, ex, -9, -2, 15, 23, 12, skin)
    dot(head, ex + side * 4, -10, 5, 8, 14, 6, ear)
    if (look.freckles) {
      for (const [px, y, r] of [[37, -19, 1.8], [46, -26, 2.2], [55, -18, 2], [62, -24, 1.5]]) {
        const radius = r * 0.68
        dot(head, side * px, y, depth(px, y), radius, radius, 0.85, freckles)
      }
    }
    if (!visible || (side < 0 && glasses?.id === 'eyePatch')) continue
    const x = side * 36
    const y = 8
    const h = woman ? 11 : 9.5
    const tilt = t => side * t * (woman ? 3.2 : 1.1)
    const arc = (t) => Math.sqrt(Math.max(0, 1 - t * t))
    strip(lids, x - 19, x + 19, t => {
      const line = y - 5 * (1 - t * t) + tilt(t)
      return [line - 2 * arc(t), line + 2 * arc(t)]
    }, liner, 1.8)
    // Draw the iris on the same curved plane as the whites. Its upper
    // edge tucks under the lash line even when viewed in profile.
    const arch = t => (1 - t * t) * (1 + 0.27 * t * t)
    const upper = t => tilt(t) + h * arch(t)
    const lower = t => tilt(t) - 8.6 * arch(t)
    strip(eyes, x - 21, x + 21, t => [y + lower(t), y + upper(t)], paint('#fff9ec'), 1.6, y)
    const cx = x - side * 1.5
    const px = cx + 3.4
    const irisLight = iris.clone().multiplyScalar(2.15)
    const pupil = paint('#181321')
    mesh(eyes, surface(26, 20, (u, v) => {
      const a = u * 2 - 1
      const sx = cx + a * 10.3
      const t = (sx - x) / 21
      const sy = lerp(Math.max(lower(t), 1 - 10.7 * arc(a)), Math.min(upper(t), 1 + 10.7 * arc(a)), v)
      const r = Math.hypot(sx - cx, sy - 1)
      const color = irisLight.clone().lerp(liner, smoothstep(sy, -7, 9))
      color.lerp(liner, smoothstep(r, 8.2, 9.8)).lerp(pupil, 1 - smoothstep(r, 5.2, 6.4))
      return [sx, sy, depth(sx, y + sy) + 2.45 + 1.4 * (1 - (r / 11) ** 2), color]
    }))
    dot(eyes, px, 4.6, depth(px, y + 4.6) + 4, 2.3, 2.4, 1.3, glint)
    dot(eyes, cx - 4, -4.5, depth(cx - 4, y - 4.5) + 3.5, 1, 1, 0.7, glint)
    strip(eyes, x - 21, x + 21, t => {
      const line = y + upper(t)
      return [line - 1.6 * arc(t), line + (woman ? 3.4 + side * t * 2 : 1.4) * arc(t)]
    }, liner, 4.4, y)
    strip(eyes, x - 20, x + 20, t => {
      const line = y + lower(t * 0.95)
      return [line - 1.1 * arc(t), line]
    }, brow, 2.2, y)
    if (woman) {
      const wing = x + side * 21
      strip(eyes, wing - 7, wing + 7, t => {
        const k = side * t
        return [y + 4 + 8 * k * k, y + 10 + 3 * k * k - k]
      }, liner, 4.6, y)
      strip(head, x - 24, x + 24, t => {
        const k = side * t
        const arch = 29 + 7 * (1 - (k - 0.18) ** 2) - 4 * Math.max(0, k - 0.45)
        const r = 3.9 * arc(t) * (1 - 0.47 * k)
        return [arch - r, arch + r]
      }, brow, 1.9)
    } else {
      strip(head, x - 24, x + 24, t => {
        const k = side * t
        const arch = 26 + 5.5 * (1 - (k - 0.35) ** 2)
        const r = 5 * arc(t) * (1 - 0.25 * k)
        return [arch - r, arch + r]
      }, brow, 2.5)
    }
  }

  if (woman) {
    const rose = paint('#bd5664').lerp(skin, 0.12)
    const seam = t => -51 + 4.6 * t * t + 0.8 * Math.sin(t * Math.PI)
    for (const upper of [false, true]) {
      mesh(head, surface(30, 7, (u, v) => {
        const t = 2 * u - 1
        const x = 26 * t
        const bow = 5.7 + 2.8 * bell(Math.abs(t) - 0.34, 0.24)
        const y = seam(t) + (upper ? bow * v : 8.6 * (v - 1)) * (1 - t * t)
        const lift = (upper ? 1 - v : v) + 2.7 * Math.sin(Math.PI * v)
        const value = upper ? 0.58 + 0.27 * v : 1 + Math.sin(Math.PI * v) * 0.23
        return [x, y, depth(x, y) + 1 + lift * (1 - t * t), rose.clone().multiplyScalar(value)]
      }))
    }
    strip(head, -26, 26, t => [seam(t) - 0.8 * (1 - t * t), seam(t) + 0.8 * (1 - t * t)], paint('#642835'), 3.2)
  } else {
    const smile = t => -51 + 4.5 * t * t + 1.6 * t
    const lip = skin.clone().lerp(paint('#a54e42'), 0.46)
    strip(head, -24, 24, t => [smile(t) - 6 * (1 - t * t), smile(t) + 3 * (1 - t * t)], lip, 1.6)
    strip(head, -25, 25, t => [smile(t) - 1.9 * (1 - t * t), smile(t) + (1 - t * t)], paint('#522a26'), 2.3)
  }
  if (beard) {
    // Follow the chin and sideburns, fading up into the cheeks.
    const shade = hair.clone().lerp(brow, 0.54)
    mesh(head, surface(64, 14, (u, v) => {
      const a = TAU * (u - 0.5)
      const line = -66 + 44 * smoothstep(Math.abs(a), 0.17, 0.85) + 24 * smoothstep(Math.abs(a), 1.16, 1.42) - 105 * smoothstep(Math.abs(a), 1.55, 2.05)
      const y = lerp(-ry, line, v)
      const [w, d, offset] = profile(y, size, woman)
      const x = w * 1.035 * Math.sin(a)
      const z = offset + d * 1.045 * Math.cos(a) + contours(x, y) * smoothstep(Math.cos(a), 0.12, 0.64)
      return [x, y - 1.5, z, shade.clone().lerp(skin, 0.24 * smoothstep(v, 0.7, 1))]
    }, true))
    strip(head, -32, 32, t => {
      const centre = -41 - 9 * t * t
      const r = 4.3 * (1 - t ** 4)
      return [centre - r, centre + r]
    }, shade, 2.5)
  }
  return { eyes, lids, face: (x, y, lift = 0) => depth(x * 1000, y * 1000) / 1000 + lift }
}

// A lock follows a curved spine. The cross-section narrows at its ends
// and catches a warm streak of light along the ridge.
function lock(path, width, thickness, color, outward) {
  const curve = new THREE.CatmullRomCurve3(path.map(point => new THREE.Vector3(...point)))
  const forward = new THREE.Vector3(...outward)
  const rows = path.length * 3
  const frames = Array.from({ length: rows + 1 }, (_, i) => {
    const t = i / rows
    const tangent = curve.getTangent(t)
    const across = tangent.clone().cross(forward).normalize()
    const normal = across.clone().cross(tangent)
    const taper = Math.sin(Math.PI * t) ** 0.62 * (1.22 - 0.55 * t)
    return { center: curve.getPoint(t), across, normal, taper }
  })
  return surface(12, rows, (u, v) => {
    const { center, across, normal, taper } = frames[Math.round(v * rows)]
    const p = center.clone()
      .addScaledVector(across, taper * width * Math.sin(TAU * u))
      .addScaledVector(normal, taper * thickness * Math.cos(TAU * u))
    const sheen = Math.max(0, Math.cos(TAU * (u - 0.085))) ** 8
    const tint = color.clone().multiplyScalar(0.66 + 0.48 * taper)
    tint.lerp(light, sheen * taper * 0.085)
    return [p.x, p.y, p.z, tint]
  }, true)
}

function coiffure({ head, look, size, mesh, crown }) {
  const { hair, hat } = look
  const [rx, ry, rz] = size
  const hairColor = paint(look.hairColor)
  const shadow = hairColor.clone().multiplyScalar(0.67)
  const flow = new THREE.Group()
  head.add(flow)
  const covered = hat !== 'none' || Boolean(look.wear?.hat) || crown || look.shades === 'up'
  const close = hair === 'buzz' || covered
  const back = [0, 0, -1]
  const front = [0, 0, 1]
  const strand = (points, width, depth, normal = front, parent = head, tint = hairColor) =>
    mesh(parent, lock(points, width, depth, tint, normal), { ink: look.hairColor, line: false })
  const scalp = surface(52, 14, (u, v) => {
    const a = TAU * (u - 0.5)
    const angle = Math.abs(a)
    const temple = smoothstep(angle, 0.62, 1.15)
    const nape = smoothstep(angle, 1.48, 2.64)
    const edge = 0.99 + 0.62 * temple + 0.8 * nape + 0.06 * Math.cos(5 * a)
    const polar = edge * (1 - v)
    const volume = (close ? 3.5 : 10) * (0.28 + 0.72 * smoothstep(v, 0, 0.12))
    const r = Math.sin(polar)
    const x = (rx + volume) * r * Math.sin(a)
    const y = (ry + volume) * Math.cos(polar)
    const z = (rz + volume) * r * Math.cos(a) - volume * 0.24 + 32 * smoothstep(-y, 26, ry)
    const c = shadow.clone().lerp(hairColor, smoothstep(v, 0, 0.5))
    return [x, y, z, c]
  }, true)
  mesh(head, scalp, { ink: look.hairColor })

  if (hair === 'waves' || hair === 'bob') {
    const bob = hair === 'bob'
    flow.position.set(0, 0.028, -0.07)
    for (let i = -3; i <= 3; i++) {
      const x = i * 27
      const end = (bob ? -132 : -339) + Math.abs(i) * (bob ? 1 : 22)
      const bend = i % 2 ? 10 : -10
      const z = Math.abs(i) * 11
      strand([
        [x * 0.47, 62, z * 0.4 + 8], [x, 0, z - 22],
        [x * 1.11 + bend, end * 0.39, z - 24], [x * 1.15 - bend, end * 0.74, z - 34],
        [x * 1.04 + bend, end, z - (bob ? 20 : 54)],
      ], 34, 29, back, flow, i % 2 ? hairColor : shadow)
    }
    for (const s of [-1, 1]) {
      strand([[s * 54, 91, 4], [s * 91, 42, 18], [s * 97, -21, 21], [s * 88, bob ? -91 : -140, bob ? 32 : 4]], 31, 24, [s, 0, 0])
      strand([[s * 58, 80, 46], [s * 83, 34, 49], [s * 84, -24, 43], [s * (bob ? 72 : 98), bob ? -89 : -105, 50]], 15, 13)
    }
  } else if (hair === 'sidePony') {
    // Sweep the back across the nape, then let the gathered ends turn
    // with the existing hair joint, just clear of the shoulder.
    for (let i = -2; i <= 2; i++) {
      const x = i * 36
      strand([
        [x * 0.6, 74, -38], [x, 6, -93 + Math.abs(i) * 13],
        [x * 0.7 - 29, -59, -61 + Math.abs(i) * 6], [-90, -73, 4], [-101, -78, 42],
      ], 32, 24, back, head, i % 2 ? hairColor : shadow)
    }
    for (const s of [-1, 1]) {
      strand([[s * 66, 75, 4], [s * 91, 28, 16], [s * 88, -24, 21],
        [s * 71, -68, -9], [s * 43, -76, -41]], 28, 19, [s, 0, 0])
      strand([[s * 57, 78, 36], [s * 84, 34, 56], [s * 82, -6, 52], [s * 87, -41, 39]], 11, 7)
    }
    flow.position.set(-0.094, -0.082, 0.035)
    for (const s of [-1, 0, 1]) {
      strand([
        [5, 6, -9], [s * 13 - 9, -29, 30], [s * 20 - 19, -80, 56],
        [s * 18 - 2, -133, 77], [s * 10 - 13, -204 + s * 24, 113],
      ], 24, 24, front, flow, s === 0 ? hairColor : hairColor.clone().multiplyScalar(0.84))
    }
    strand([[0, -3, 0], [1, -35, 51], [-20, -86, 79], [-6, -124, 96], [-17, -181, 115]], 10, 9, front, flow)
  } else if (hair === 'ponytail') {
    flow.position.set(0, covered ? -0.021 : 0.053, -0.095)
    for (const s of [-1, 0, 1]) {
      strand([[0, -3, 10], [s * 12, 4, -38], [s * 21, -71, -68], [s * 23, -156, -67], [s * 19 + 21, -245 + s * 27, -98]], 26, 29, back, flow)
    }
  } else if (hair === 'tied' || hair === 'bun') {
    const high = hair === 'bun' && !covered
    flow.position.set(0, covered ? -0.031 : high ? 0.105 : 0.04, high ? -0.058 : -0.102)
    const r = high ? 50 : 34
    for (let i = -1; i <= 1; i++) {
      const x = i * r * 0.55
      strand([[0, -r * 0.78, 4], [x, -r * 0.39, -r * 0.5], [x, r * 0.52, -r * 0.45], [0, r * 0.77, r * 0.34]], r * 0.56, r * 0.68, back, flow)
    }
  }

  if (!covered && hair === 'quiff') {
    for (const s of [-1, 1]) {
      strand([[s * 60, 53, 56], [s * 91, 44, 32], [s * 100, 8, 24], [s * 94, -15, 30]], 19, 12, [s, 0, 0])
      strand([[s * 62, 43, 48], [s * 85, 79, -8], [s * 48, 88, -79], [s * 24, 29, -106]], 29, 20, [s, 1, -0.25])
    }
    strand([[-80, 58, 32], [-40, 112, 30], [31, 124, 26], [90, 118, 5]], 42, 37, [0, 0.2, 1])
    strand([[-77, 42, 47], [-51, 86, 74], [12, 99, 78], [87, 116, 48]], 32, 29)
    strand([[-64, 51, 63], [-28, 73, 90], [24, 76, 86], [76, 91, 62]], 17, 15)
    strand([[7, 77, 67], [63, 72, 60], [89, 39, 37]], 19, 16)
  } else if (hair === 'curls' && !covered) {
    // Two staggered rows like a spiral, keeping every curl clear of the eyes.
    for (let i = 0; i < 16; i++) {
      const a = TAU * i / 10 + (i >= 10 ? 0.31 : 0)
      const r = i < 10 ? 91 : 48
      const y = i < 10 ? 46 + 31 * Math.cos(a) : 102
      const x = Math.sin(a) * r
      const z = Math.cos(a) * r
      const normal = [Math.sin(a), 0.44, Math.cos(a)]
      strand([[x - 19, y - 16, z - 12], [x, y + 9, z], [x + 19, y - 13, z + 9]], 31, 32, normal)
    }
  } else if (hair === 'bob' && !covered) {
    for (let i = -2; i <= 2; i++) {
      const x = i * 29
      strand([[0, 108, 6], [x * 0.72, 94, 58], [x, 72, 81 - 0.004 * x * x], [x + 11, 42 + (i % 2) * 5, 95 - 0.005 * x * x]], 26, 15)
    }
  } else if (!close) {
    // Parted crown and swept fringe for the pulled-back cuts and loose waves.
    strand([[-36, 100, 46], [-1, 93, 73], [58, 69, 64], [96, 17, 33]], 26, 23)
    strand([[-41, 96, 36], [-70, 65, 60], [-91, 6, 39]], 20, 17)
    strand([[-34, 97, 52], [-12, 75, 84], [39, 59, 82], [79, 33, 54]], 13, 12)
    for (const s of [-1, 1]) {
      strand([[s * 42, 78, 39], [s * 87, 57, -22], [s * 83, 27, -64], [0, 24, -98]], 29, 17, [s, 0.5, -0.5])
      if (hair !== 'waves' && hair !== 'sidePony') strand([[s * 82, 50, 36], [s * 93, 16, 43], [s * 88, -37, 45]], 10, 7)
    }
  }
  return flow
}

export function buildHead(head, look, radii, add, crown) {
  const material = toon('#ffffff', { vertexColors: true })
  const mesh = (parent, geometry, options = quiet, finish = material) => add(parent, geometry, finish, options)
  const parts = { head, look, size: radii.map(r => r * 1000), mesh, crown }
  return { ...portrait(parts), flow: coiffure(parts) }
}
