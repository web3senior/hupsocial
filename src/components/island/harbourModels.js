/** Shared fittings for docks, treasure sandbars and owner displays. */
import { beachKit, bloom } from './beachModels'

const sides = [-1, 1]
const brass = '#ffc05c'
const oak = '#864328'
const rope = '#ffe3a2'
const navy = '#204060'
const enamel = '#19b5b1'
const gold = '#e99824'

export function jetty(width, length) {
  const { put, link, finish } = beachKit()
  const planks = Math.ceil(length / 0.53)
  const step = length / planks
  const gap = width / 2 - 0.14
  for (let i = 0; i < planks; i++) {
    const z = step * (i + 0.5) - length / 2
    put('box', ['#c97d44', '#e79654', '#d88b47', '#e5a159'][i % 4], 0, -0.084, z, width, 0.168, step - 0.021)
    for (const s of sides) put('cord', '#6e4c40', s * (gap - 0.13), 0, z, 0.035, 0.019, 0.035)
  }
  const spans = Math.max(2, Math.round(length / 2.45))
  const span = (length - 0.46) / spans
  for (const s of sides) {
    const x = gap * s
    put('box', oak, x, -0.2, 0, 0.22, 0.22, length)
    for (let i = 0; i <= spans; i++) {
      const z = span * (i - spans / 2)
      put('rod', oak, x, -0.695, z, 0.13, 2.86, 0.13)
      put('rod', '#da8747', x, 0.74, z, 0.154, 0.088, 0.154)
      for (const y of [0.46, 0.53, 0.6]) put('band', rope, x, y, z, 0.138, 0.28, 0.138)
      if (i === spans) continue
      for (let k = 0; k < 4; k++) {
        const knot = t => [x, 0.56 - 0.22 * Math.sin(Math.PI * t), z + span * t]
        link(rope, knot(k / 4), knot((k + 1) / 4), 0.042)
      }
    }
  }
  // Life ring on the seaward post. Both ends of the deck stay open.
  const x = gap + 0.17
  const z = length / 2 - 0.24
  put('ring', '#fa5135', x, 0.28, z, 0.363, 0.51, 0.363, 0, 0, Math.PI / 2)
  for (const s of sides) {
    put('box', '#fff8d9', x, 0.28 + s * 0.36, z, 0.21, 0.16, 0.155)
    put('box', '#fff8d9', x, 0.28, z + s * 0.36, 0.21, 0.155, 0.16)
  }
  // A reel and striped float on the outer side of the fishing rail.
  const rod = -gap - 0.12
  const tip = rod - 1.14
  link(navy, [rod, 0.23, z], [tip, 1.86, z], 0.031)
  link(brass, [rod, 0.23, z], [rod - 0.32, 0.69, z], 0.066)
  put('rod', enamel, rod - 0.42, 0.704, z, 0.145, 0.108, 0.145, Math.PI / 2)
  put('rod', brass, rod - 0.42, 0.704, z, 0.065, 0.17, 0.065, Math.PI / 2)
  link(rope, [tip, 1.86, z], [tip, -0.5, z], 0.009)
  put('bud', '#fa5135', tip, -0.52, z, 0.107, 0.2, 0.107)
  put('rod', rope, tip, -0.5, z, 0.104, 0.068, 0.104)
  for (const side of sides) {
    put('rod', navy, side * gap, 0.97, -z, 0.135, 0.46, 0.135)
    put('rod', brass, side * gap, 1.18, -z, 0.186, 0.092, 0.186)
    put('bud', enamel, side * gap, 1.27, -z, 0.147)
  }
  return finish()
}

export function cargo(crate) {
  const { put, finish } = beachKit()
  if (crate) {
    put('box', '#d9914b', 0, 0, 0, 0.94)
    for (const s of sides) {
      put('box', oak, 0, 0.414 * s, 0, 1, 0.126, 1)
      put('box', '#a3542f', 0, 0, 0.483 * s, 1.12, 0.125, 0.055, 0, 0, s * 0.7)
      put('box', '#a3542f', 0.483 * s, 0, 0, 0.055, 0.125, 1.12, s * 0.7)
      put('box', oak, 0, 0.481, 0.36 * s, 0.98, 0.049, 0.108)
      for (const t of sides) {
        put('box', oak, 0.415 * s, 0, 0.415 * t, 0.147, 0.94, 0.147)
        put('bud', brass, 0.415 * s, 0.514, 0.36 * t, 0.034)
      }
    }
  } else {
    put('rod', oak, 0, 0, 0, 0.31, 0.91, 0.31)
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6
      put('box', i % 2 ? '#a95b37' : '#c98146', 0.303 * Math.sin(a), 0, 0.303 * Math.cos(a), 0.164, 0.88, 0.058, 0, a)
    }
    for (const s of sides) {
      put('rod', '#45445a', 0, s * 0.267, 0, 0.36, 0.082, 0.36)
      put('band', brass, 0, s * 0.426, 0, 0.32, 0.22, 0.32)
    }
    put('rod', '#df9653', 0.124, 0.47, 0, 0.057, 0.06, 0.057)
  }
  return finish()
}

// Keep all trim inside the outer moulding so the picture stays unobscured.
export function displayTrim(width, height, thickness) {
  const { put, finish } = beachKit()
  const x = (width - thickness) / 2
  const y = (height - thickness) / 2
  const r = thickness * 0.23
  for (const s of sides) {
    put('box', rope, 0, s * y, 0, width - thickness, r, r)
    put('box', rope, s * x, 0, 0, r, height - thickness, r)
    for (const t of sides) {
      put('box', oak, s * x, t * y, 0, r * 2.9, r * 2.9, r * 1.5, 0, 0, Math.PI / 4)
      put('bud', brass, s * x, t * y, r, r * 1.25)
    }
  }
  return finish()
}

export function flagStaff(height, golden) {
  const { put, link, finish } = beachKit()
  const metal = golden ? brass : '#e8e4cf'
  put('rod', navy, 0, 0.16, 0, 0.35, 0.37, 0.35)
  put('rod', metal, 0, height / 2, 0, 0.073, height, 0.073)
  put('rod', oak, 0, 0.79, 0, 0.148, 1.13, 0.148)
  for (const y of [0.33, 0.43, 1.17, 1.32]) put('band', metal, 0, y, 0, 0.155, 0.34, 0.155)
  for (const y of [height - 1.4, height - 0.11]) put('rod', navy, 0, y, 0, 0.12, 0.096, 0.12)
  link(rope, [-0.12, height, 0], [-0.16, 1.19, 0], 0.018)
  put('rod', navy, 0, height, 0, 0.18, 0.105, 0.18)
  put('bud', metal, 0, height + 0.16, 0, 0.18, 0.22, 0.18)
  put('cone', golden ? enamel : '#ff6986', 0, height + 0.41, 0, 0.126, 0.28, 0.126)
  return finish()
}

/** Crown-shaped basket, with open windows around the floating beacon crystal. */
export function beaconTower() {
  const { put, link, finish } = beachKit()
  put('rod', navy, 0, 0.17, 0, 0.48, 0.34, 0.48)
  put('rod', gold, 0, 0.46, 0, 0.338, 0.34, 0.338)
  put('rod', '#197785', 0, 1.17, 0, 0.237, 1.34, 0.237)
  for (const [y, r] of [[0.08, 0.45], [0.32, 0.45], [0.63, 0.342], [1.73, 0.33], [1.91, 0.504], [2.83, 0.47]]) {
    put('band', brass, 0, y, 0, r, 0.54, r)
  }
  put('rod', gold, 0, 1.87, 0, 0.485, 0.204, 0.485)
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3
    const x = Math.cos(a)
    const z = Math.sin(a)
    put('rod', brass, 0.244 * x, 1.17, 0.244 * z, 0.042, 1.16, 0.042)
    link(gold, [0.48 * x, 1.93, 0.48 * z], [0.47 * x, 2.85, 0.47 * z], 0.031)
    put('cone', brass, 0.47 * x, 2.98, 0.47 * z, 0.104, k % 2 ? 0.32 : 0.49, 0.104)
    put('bud', enamel, 0.5 * x, 1.902, 0.5 * z, 0.082)
  }
  return finish()
}

export function markerTower() {
  const { put, finish } = beachKit()
  put('rod', navy, 0, 1.12, 0, 0.089, 2.24, 0.089)
  for (let k = 0; k < 6; k++) put('rod', k % 2 ? rope : enamel, 0, k * 0.26 + 0.18, 0, 0.113, 0.26, 0.113)
  put('rod', oak, 0, 0.176, 0, 0.27, 0.42, 0.27)
  put('rod', brass, 0, 2.23, 0, 0.306, 0.098, 0.306)
  put('band', brass, 0, 2.58, 0, 0.39, 0.33, 0.39, Math.PI / 2)
  put('bud', enamel, 0, 3, 0, 0.095)
  return finish()
}

export function treasureBeach() {
  const { put, finish } = beachKit()
  // Keep the centre available for visitors and the half-buried cargo.
  for (const s of sides) {
    const x = s * 1.18
    for (let k = 0; k < 7; k++) {
      const a = k * 2.4
      put('bud', k % 2 ? '#579d38' : '#9dcb39', x + Math.sin(a) * 0.22, 0.17, 0.13 + Math.cos(a) * 0.22, 0.096, 0.39, 0.057, 0, a - Math.PI / 2, -0.75)
    }
    bloom(put, x, 0.43, 0.19, 0.172, s > 0 ? '#ff6274' : rope)
    for (let k = 0; k < 7; k++) {
      put('rod', k % 2 ? '#ffdb59' : gold, s * (0.32 + 0.12 * k), 0.024 + 0.022 * (k % 3), 1.24 + 0.17 * Math.cos(2.4 * k), 0.11, 0.049, 0.11, Math.sin(k) * 0.31)
    }
  }
  return finish()
}

export function treasureGems(color) {
  const { put, parts, finish } = beachKit()
  // Hexagonal shafts with bevelled, two-tone points and gold at the base.
  for (const [x, z, tilt, size] of [[0, 0, -0.13, 1], [0.2, 0.086, -0.61, 0.62], [-0.18, 0.106, 0.52, 0.7]]) {
    const start = parts.length
    put('rod', color, 0, 0.31 * size, 0, 0.137 * size, 0.59 * size, 0.137 * size)
    put('cone', '#c4faff', 0, 0.71 * size, 0, 0.139 * size, 0.22 * size, 0.139 * size)
    put('band', brass, 0, 0.19 * size, 0, 0.14 * size, 0.21 * size, 0.14 * size)
    for (const part of parts.slice(start)) part.rotateZ(tilt).translate(x, 0, z)
  }
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4
    put('bud', k % 3 ? '#88716c' : '#ffd34d', 0.31 * Math.cos(a), 0.07, 0.263 * Math.sin(a), 0.13, 0.127, 0.113)
  }
  return finish()
}
