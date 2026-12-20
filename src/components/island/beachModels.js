/** Painted beach props shared by the public islands and the build palette. */
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { piece, UP } from './modelPieces'
import { tint } from './sceneryModels'

const TAU = Math.PI * 2
const cream = '#fff1c7'
const oak = '#96542f'
const bamboo = '#de9651'
const honey = '#ffbd33'
const pink = '#ff5273'
const aqua = '#16c4bf'
const leaf = '#559e39'
const sides = [-1, 1]

/** Assemble all the little details in one indexed, vertex-coloured geometry. */
export function beachKit() {
  const parts = []
  const put = (shape, color, x, y, z, w, h = w, d = w, rx = 0, ry = 0, rz = 0) => {
    parts.push(piece(shape, color, [x, y, z], [w, h, d], [rx, ry, rz]))
  }
  const link = (color, a, b, r) => {
    const from = new THREE.Vector3(...a)
    const to = new THREE.Vector3(...b)
    const axis = to.clone().sub(from)
    const size = [r, axis.length(), r]
    parts.push(piece('cord', color, from.lerp(to, 0.5).toArray(), size, new THREE.Quaternion().setFromUnitVectors(UP, axis.normalize())))
  }
  const finish = () => {
    const geometry = mergeGeometries(parts)
    parts.forEach(part => part.dispose())
    return geometry
  }
  return { put, link, parts, finish }
}

/** The ring is centred at the origin. Its neck curves forward in the YZ plane. */
export function flamingoFloat() {
  const { put, parts, finish } = beachKit()
  const coral = '#ff4783'
  const blush = '#ff93b7'
  const ink = '#33223e'
  const tube = new THREE.TorusGeometry(0.59, 0.235, 16, 48)
  parts.push(tint(tube.rotateX(-Math.PI / 2).scale(1, 0.81, 1.17), coral))
  // Recessed sling and padded headrest.
  put('ball', '#ed3776', 0, 0.075, 0, 0.47, 0.055, 0.6)
  put('ball', blush, 0, 0.145, -0.738, 0.41, 0.108, 0.188, 0.22)
  for (const side of sides) {
    put('ball', '#f32c72', side * 0.733, 0.045, -0.06, 0.129, 0.194, 0.437, 0.2)
    for (let k = 0; k < 3; k++) {
      put('ball', [blush, '#ff6699', '#ff5086'][k], side * 0.803, 0.163 - k * 0.078, -0.15 + k * 0.077, 0.079, 0.076, 0.308, 0.36)
    }
  }
  const neck = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.07, 0.735),
    new THREE.Vector3(0, 0.34, 0.877),
    new THREE.Vector3(0, 0.623, 0.781),
    new THREE.Vector3(0, 0.846, 0.745),
    new THREE.Vector3(0, 0.985, 0.899),
  ])
  put('ball', coral, 0, 0.167, 0.788, 0.152, 0.15, 0.166)
  parts.push(tint(new THREE.TubeGeometry(neck, 28, 0.115, 14), coral))
  put('ball', coral, 0, 1, 0.93, 0.204, 0.199, 0.24)
  put('ball', cream, 0, 0.978, 1.121, 0.157, 0.121, 0.154, 0.29)
  put('ball', ink, 0, 0.866, 1.234, 0.107, 0.164, 0.095, -0.36)
  for (const side of sides) {
    put('ball', ink, side * 0.184, 1.042, 0.985, 0.034, 0.052, 0.044)
    put('bud', '#ffffff', side * 0.215, 1.062, 0.992, 0.015)
    put('ball', blush, side * 0.187, 0.963, 0.945, 0.022, 0.031, 0.056)
  }
  return finish()
}

export function bloom(put, x, y, z, r, color) {
  for (let k = 0; k < 5; k++) {
    const a = k * TAU / 5
    put('bud', color, x + Math.sin(a) * r * 0.55, y, z + Math.cos(a) * r * 0.55, r * 0.39, r * 0.28, r * 0.57, 0, a)
  }
  put('bud', honey, x, y + r * 0.24, z, r * 0.4)
}

function foliage(put, x, y, z, size) {
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4
    const r = (0.25 + 0.07 * (i % 3)) * size
    const h = (0.25 + 0.05 * (i % 4)) * size
    put('bud', ['#28865a', '#88bd32', '#b9da42'][i % 3], x + Math.sin(a) * r, y + h, z + Math.cos(a) * r, size * 0.16, Math.hypot(r, h) * 1.14, size * 0.09, 0, a - Math.PI / 2, -Math.atan2(r, h))
  }
}

export function beachGarden(kind) {
  const { put, link, finish } = beachKit()
  if (kind === 'reef') {
    put('bud', '#447b80', 0, 0, 0, 1.22, 0.36, 0.86)
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 0.39
      const length = 0.5 + 0.32 * Math.cos(i * 3)
      const color = ['#fa6278', '#ffa737', '#fa7fae'][i % 3]
      link(color, [x, 0.12, 0], [1.2 * x, length, 0.15], 0.091)
      for (const side of sides) {
        const tip = [x * 1.2 + side * 0.13, length + 0.18, 0.22]
        link(color, [1.12 * x, length * 0.83, 0.1], tip, 0.065)
        put('bud', '#ffe4a3', ...tip, 0.073)
      }
    }
    for (let i = 0; i < 3; i++) {
      put('rod', '#b08add', i * 0.31 - 0.42, 0.29, -0.41, 0.13, 0.74 - i * 0.09, 0.13)
      put('rod', '#6e4a9a', i * 0.31 - 0.42, 0.67 - i * 0.045, -0.41, 0.084, 0.022, 0.084)
    }
  } else if (kind === 'shell') {
    for (let i = -3; i <= 3; i++) {
      const a = i * 0.36
      put('bud', i % 2 ? '#ffbaa1' : cream, Math.sin(a) * 0.29, 0.09, Math.cos(a) * 0.29, 0.105, 0.1, 0.33, 0, a)
    }
    put('bud', '#ce9265', 0.59, 0.06, 0.29, 0.23, 0.18, 0.16)
    put('bud', '#efa974', -0.44, 0.03, -0.23, 0.3, 0.14, 0.22)
  } else {
    put('bud', '#297e42', 0, 0.12, 0, 0.86, 0.45, 0.7)
    foliage(put, -0.26, 0.14, -0.1, 1.04)
    foliage(put, 0.44, 0.15, 0.19, 0.67)
    bloom(put, 0.24, 0.65, 0.32, 0.28, pink)
    bloom(put, -0.4, 0.59, 0.45, 0.23, cream)
    bloom(put, -0.15, 0.71, -0.48, 0.22, honey)
  }
  return finish()
}

function stripedRoof(kit, y, radius, accent) {
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12
    const color = i % 2 ? cream : accent
    const panel = new THREE.CylinderGeometry(0.06, radius, radius * 0.44, 3, 1, true, a - TAU / 24, TAU / 12)
    kit.parts.push(tint(panel.translate(0, y + radius * 0.22, 0), color))
    kit.put('bud', color, Math.sin(a) * radius * 0.96, y, Math.cos(a) * radius * 0.96, radius * 0.27, 0.145, radius * 0.075, 0, a)
    kit.link(bamboo, [0, y + radius * 0.42, 0], [Math.sin(a) * radius * 0.97, y - 0.02, Math.cos(a) * radius * 0.97], 0.023)
  }
  kit.put('bud', honey, 0, y + radius * 0.45, 0, 0.135)
}

function board(kit, x, z, angle, color) {
  const { put } = kit
  const bottom = kit.parts.length
  put('ball', color, 0, 0, 0, 0.35, 1.22, 0.095)
  put('bud', cream, 0, 0, 0, 0.039, 1.205, 0.103)
  for (const side of sides) {
    put('bud', honey, 0, 0.32, side * 0.08, 0.165, 0.165, 0.028)
    put('bud', cream, 0, -0.34, side * 0.069, 0.29, 0.066, 0.035, 0, 0, 0.25)
    put('bud', cream, 0, -0.55, side * 0.063, 0.27, 0.045, 0.035, 0, 0, 0.25)
  }
  for (const part of kit.parts.slice(bottom)) part.rotateZ(angle).rotateX(-0.15).translate(x, 1.14, z)
}

function turret(kit, x, z, height, size) {
  const { put } = kit
  put('rod', '#edb75f', x, height / 2, z, size, height, size)
  put('rod', '#ffdb88', x, height, z, size * 1.12, size * 0.36, size * 1.12)
  for (let i = 0; i < 7; i++) {
    const a = TAU * i / 7
    put('box', '#ffda82', x + size * Math.sin(a) * 0.84, height + size * 0.33, z + size * Math.cos(a) * 0.84, size * 0.42, size * 0.49, size * 0.38, 0, a)
  }
  put('bud', '#985435', x, height * 0.65, z + size * 0.96, size * 0.21, height * 0.15, size * 0.08)
}

/** A different hangout on each stretch of the ring. Local +Z faces the lawn. */
export function hangout({ scene, accent, trim }) {
  const kit = beachKit()
  const { put, link } = kit
  const wood = (x, y, z, w, h, d) => put('box', oak, x, y, z, w, h, d)
  if (scene === 'surf' || scene === 'juice') {
    for (const side of sides) {
      wood(side * 1.48, 1.34, 0, 0.18, 2.85, 0.18)
      put('band', honey, side * 1.48, 2, 0, 0.14)
    }
    for (let i = -4; i <= 4; i++) {
      const x = i * 0.41
      const color = i % 2 ? cream : accent
      put('box', color, x, 2.75, 0, 0.413, 0.15, 2.1, 0.27)
      put('bud', color, x, 2.43, 0.99, 0.215, 0.23, 0.08)
    }
    if (scene === 'surf') {
      wood(0, 0.44, 0, 3.2, 0.18, 0.14)
      wood(0, 1.34, 0, 3.2, 0.18, 0.14)
      for (const side of sides) board(kit, side * 0.89, 0.42, -side * 0.2, side === 1 ? pink : honey)
      board(kit, 0, 0.42, 0, aqua)
      put('ring', '#ed5946', -1.64, 1.5, 0.2, 0.35, 0.35, 0.35, Math.PI / 2)
    } else {
      wood(0, 0.51, 0.28, 2.92, 1.04, 0.9)
      put('box', bamboo, 0, 1.07, 0.28, 3.34, 0.15, 1.15)
      for (let i = -6; i <= 6; i++) put('box', i % 2 ? trim : accent, i * 0.218, 0.5, 0.75, 0.206, 0.9, 0.09)
      for (let i = -2; i <= 2; i++) {
        const x = 0.54 * i
        put('bud', [honey, pink, '#91bd27'][Math.abs(i)], x, 1.31, 0.39, 0.24, 0.21, 0.21)
        link(cream, [x, 1.4, 0.4], [x + 0.12, 1.73, 0.4], 0.025)
        put('cone', i % 2 ? pink : aqua, x + 0.12, 1.71, 0.4, 0.16, 0.13, 0.16)
      }
    }
  } else if (scene === 'pearl') {
    for (let i = -5; i <= 5; i++) {
      const a = i * 0.243
      put('bud', i % 2 ? '#ffa9df' : accent, Math.sin(a) * 1.12, 0.54 + Math.cos(a) * 1.23, -0.21, 0.365, 1.43, 0.29, -0.24, 0, -a)
      put('bud', i % 2 ? '#ffd5de' : '#f8aaef', Math.sin(a) * 1.09, 0.42, Math.cos(a) * 0.78, 0.36, 0.23, 1.05, 0, a)
    }
    put('ball', '#c5f8ff', 0, 1.36, 0.56, 0.8)
    put('bud', '#ffffff', 0.34, 1.72, 1.17, 0.16)
    put('band', cream, 0, 1.31, 0.57, 0.86, 0.47, 0.86, 0, 0, 0.43)
  } else if (scene === 'castle') {
    put('box', '#dd9955', 0, 0.66, 0, 2.96, 1.46, 1.33)
    turret(kit, 0, -0.21, 2.69, 0.76)
    for (const side of sides) {
      turret(kit, side * 1.35, 0.51, 1.97, 0.52)
      put('cone', accent, side * 1.35, 2.53, 0.51, 0.53, 0.92, 0.53)
    }
    put('box', oak, 0, 0.45, 0.68, 0.87, 0.92, 0.13)
    put('bud', oak, 0, 0.9, 0.68, 0.435, 0.42, 0.08)
    put('cone', trim, 0, 3.53, -0.21, 0.77, 1.5, 0.77)
    put('bud', honey, 0, 4.31, -0.21, 0.17)
  } else if (scene === 'hammock') {
    for (const side of sides) {
      link(oak, [side * 1.76, -0.23, 0], [side * 2.26, 3.2, 0], 0.13)
      for (let i = 0; i < 3; i++) put('band', bamboo, side * 2.12, 2.13 + i * 0.09, 0, 0.16)
      for (const edge of sides) link(cream, [side * 2.12, 2.18, 0], [side * 1.61, 1.6, edge * 0.52], 0.037)
    }
    for (let i = -5; i <= 5; i++) {
      const x = i * 0.3
      put('box', i % 2 ? cream : accent, x, 0.59 + x * x * 0.38, 0, Math.hypot(0.31, x * 0.23), 0.11, 1.06, 0, 0, Math.atan(x * 0.76))
      put('bud', i % 2 ? honey : trim, x * 1.45, 2.53 + 0.27 * x * x, 0, 0.12)
      if (i > -5) link(oak, [(x - 0.3) * 1.45, 2.53 + 0.27 * (x - 0.3) ** 2, 0], [x * 1.45, 2.53 + 0.27 * x * x, 0], 0.022)
    }
    put('bud', aqua, -1.06, 1.2, 0, 0.34, 0.21, 0.49, 0, 0, -0.64)
  } else {
    put('rod', cream, 0, 1.28, 0, 1, 2.62, 1)
    put('rod', trim, 0, 0.33, 0, 1.04, 0.74, 1.04)
    put('cone', accent, 0, 3.45, 0, 1.39, 1.94, 1.39)
    put('rod', oak, 0, 2.56, 0, 1.36, 0.15, 1.36)
    put('box', oak, 0, 0.61, 1, 0.68, 1.26, 0.15)
    put('bud', honey, 0.21, 0.73, 1.11, 0.07)
    for (const side of sides) put('bud', trim, side * 0.96, 1.67, 0, 0.11, 0.42, 0.28)
  }
  for (const side of sides) {
    foliage(put, side * 1.76, 0, 0.49, 1.35)
    bloom(put, side * 1.74, 0.72, 0.9, 0.31, side < 0 ? pink : honey)
  }
  return kit.finish()
}

export function pinwheel() {
  const { put, parts, finish } = beachKit()
  for (let k = 0; k < 4; k++) {
    const turn = k * Math.PI / 2
    const color = [pink, aqua, honey, '#ab72ef'][k]
    parts.push(piece('box', cream, [0, 0.52, 0], [0.07, 0.95, 0.07]).rotateZ(turn))
    parts.push(piece('box', color, [0.14, 0.64, -0.02], [0.29, 0.71, 0.052], [0, 0.33, 0]).rotateZ(turn))
    parts.push(piece('box', cream, [0.14, 0.85, 0], [0.29, 0.09, 0.068], [0, 0.33, 0]).rotateZ(turn))
  }
  put('bud', honey, 0, 0, 0, 0.155)
  put('rod', oak, 0, 0, -0.15, 0.071, 0.31, 0.071, Math.PI / 2)
  return finish()
}

export function signFrame({ width, height, centre }, color, golden) {
  const { put, finish } = beachKit()
  const wood = golden ? '#c88512' : '#7b442d'
  const cap = golden ? '#ffd660' : color
  const top = centre + height / 2
  put('box', wood, 0, centre, 0, width, height, 0.08)
  for (const side of sides) {
    const x = side * (width / 2 - 0.3)
    put('rod', wood, x, 0.56, 0, 0.115, 1.8, 0.115)
    put('rod', bamboo, x, 0.87, 0, 0.12, 0.61, 0.12)
    for (const y of [0.44, 0.54, 1.23, 1.34]) put('band', cream, x, y, 0, 0.12, 0.23, 0.12)
    put('bud', honey, x, top + 0.19, 0, 0.121)
    put('box', wood, side * width / 2, centre, 0, 0.094, height + 0.14, 0.16)
    put('box', wood, 0, centre + side * height / 2, 0, width + 0.24, 0.095, 0.19)
  }
  put('box', cap, 0, top + 0.105, 0, width + 0.32, 0.12, 0.28)
  put('rod', bamboo, -1.25, top + 0.4, 0, 0.04, 0.77, 0.04)
  if (golden) {
    put('box', '#924918', 0, top + 0.21, 0, 1.05, 0.123, 0.19)
    for (let k = -2; k <= 2; k++) {
      const h = 0.39 - Math.abs(k) * 0.08
      put('pyramid', '#ffcf51', k * 0.214, top + 0.25 + h / 2, 0, 0.205, h, 0.158, 0, 0, -k * 0.14)
      put('bud', k === 0 ? aqua : cream, k * 0.236, top + 0.25 + h, 0, 0.064)
    }
    for (const s of sides) put('bud', aqua, 0, top + 0.26, 0.11 * s, 0.097, 0.114, 0.062)
  }
  return finish()
}

function sunbed(kit, accent) {
  const { put, link } = kit
  for (const s of sides) {
    for (const z of [-0.56, 0.71]) put('box', oak, 0.36 * s, 0.18, z, 0.08, 0.38, 0.088)
    link(bamboo, [s * 0.4, 0.35, -0.5], [s * 0.4, 0.35, 1], 0.043)
    link(bamboo, [s * 0.4, 0.35, -0.5], [s * 0.4, 0.98, -1.02], 0.043)
  }
  for (let i = -3; i <= 3; i++) {
    const color = i % 2 ? accent : cream
    put('box', color, i * 0.106, 0.37, 0.25, 0.107, 0.09, 1.5)
    put('box', color, i * 0.106, 0.67, -0.74, 0.107, 0.09, 0.83, 0.89)
  }
  put('bud', '#fff8e6', 0, 0.87, -0.79, 0.336, 0.12, 0.18, 0.9)
}

function volleyball(kit, x, y, z, radius) {
  const colors = [pink, cream, honey, cream, aqua, cream]
  colors.forEach((color, i) => {
    const panel = new THREE.SphereGeometry(radius, 5, 10, i * TAU / 6, TAU / 6)
    kit.parts.push(tint(panel.rotateZ(0.65).translate(x, y, z), color))
  })
  kit.put('bud', cream, x - radius * 0.59, y + 0.78 * radius, z, radius * 0.14)
}

export const cabanaLights = Array.from({ length: 12 }, (_, i) => {
  const a = i * TAU / 12
  return { x: 2.08 * Math.sin(a), z: 2.08 * Math.cos(a), y: 2.43, color: [honey, pink, aqua, cream][i % 4] }
})

export function cabana(theme) {
  const kit = beachKit()
  const { put, parts } = kit
  stripedRoof(kit, 2.67, 2.15, theme.accent)
  for (const { x, y, z, color } of cabanaLights) {
    put('cord', oak, x, y + 0.12, z, 0.022, 0.18, 0.022)
    put('bud', color, x, y, z, 0.087, 0.106, 0.087)
  }
  put('rod', bamboo, 0, 1.37, 0, 0.082, 2.95, 0.082)
  put('rod', oak, 0, 0.17, 0, 0.25, 0.38, 0.25)
  for (const s of sides) {
    const start = parts.length
    sunbed(kit, s === 1 ? theme.trim : theme.accent)
    for (const part of parts.slice(start)) part.rotateY(-0.2 * s).translate(s * 0.98, 0, 0.42)
    foliage(put, s * 1.49, -0.08, -0.55, 1.6)
    bloom(put, s * 1.42, 0.69, -0.48, 0.26, pink)
  }
  return kit.finish()
}

/** Mosaic plaza with inset compass points, flush with the flat lawn. */
export function sundial() {
  const { put, parts, finish } = beachKit()
  for (let i = 0; i < 21; i++) {
    const a = i * TAU / 21
    const radius = 2.27 + 0.09 * Math.cos(i * 5)
    put('rod', ['#edc683', '#ffe4ad', '#ecc88f'][i % 3], radius * Math.sin(a), -0.024, radius * Math.cos(a), 0.38, 0.12, 0.51, 0, a)
  }
  put('rod', '#d2a460', 0, -0.042, 0, 1.24, 0.16, 1.24)
  put('rod', cream, 0, -0.032, 0, 1.12, 0.16, 1.12)
  for (let i = 0; i < 8; i++) {
    const h = i % 2 === 0 ? 1.04 : 0.65
    parts.push(piece('pyramid', i % 2 ? '#f59648' : '#268f99', [0, 0.065, h / 2], [0.19, h, 0.025], [Math.PI / 2, 0, 0]).rotateY(i * TAU / 8))
  }
  put('rod', honey, 0, 0.069, 0, 0.21, 0.07, 0.21)
  for (let i = 0; i < 5; i++) {
    const side = i % 2 ? 1 : -1
    put('bud', i % 2 ? cream : '#edbf81', side * 0.24, 0, 3.08 + i * 0.39, 0.43, 0.082, 0.255, 0, side * 0.22)
  }
  for (let i = 0; i < 6; i++) {
    const a = 0.85 + i * TAU / 6
    const x = Math.sin(a) * 3.6
    const z = Math.cos(a) * 3.6
    foliage(put, x, -0.07, z, 0.49)
    bloom(put, x, 0.25, z, 0.18, i % 2 ? pink : cream)
  }
  return finish()
}

/** Larger starter items use the same models people see on the unclaimed beaches. */
export function beachFurniture(id) {
  const kit = beachKit()
  const { put, link } = kit
  switch (id) {
    case 'umbrella':
      stripedRoof(kit, 2.32, 1.8, '#f35470')
      put('rod', cream, 0, 1.47, 0, 0.06, 3, 0.06)
      put('rod', bamboo, 0, 0.14, 0, 0.26, 0.33, 0.26)
      break
    case 'surfboard':
      board(kit, 0, 0, 0, '#0eb9c4')
      break
    case 'ball':
      volleyball(kit, 0, 0.42, 0, 0.43)
      break
    case 'lounger':
      sunbed(kit, '#35adec')
      break
    case 'flowers':
      put('rod', '#ad5b37', 0, 0.12, 0, 0.69, 0.29, 0.69)
      put('band', bamboo, 0, 0.28, 0, 0.68)
      put('bud', '#398642', 0, 0.37, 0, 0.68, 0.27, 0.68)
      for (let i = 0; i < 7; i++) {
        const a = TAU * i / 7
        const x = Math.sin(a) * 0.51
        const z = Math.cos(a) * 0.51
        const y = 0.61 + 0.095 * Math.sin(i * 3.8)
        link(leaf, [x, 0.35, z], [x, y, z], 0.024)
        bloom(put, x, y, z, 0.22, [pink, cream, '#bb91fa', honey][i % 4])
      }
      bloom(put, 0, 0.72, 0, 0.29, '#ff8754')
      break
    case 'bush':
      put('ball', '#43882f', 0, 0.51, 0, 1, 0.69, 0.86)
      put('ball', '#80b935', 0, 0.97, 0, 0.81, 0.71, 0.72)
      for (let i = 0; i < 9; i++) {
        const a = i * TAU / 9
        const y = 0.49 + 0.28 * Math.cos(a * 3)
        put('bud', i % 2 ? '#5ca931' : '#8cbe39', 0.69 * Math.sin(a), y, 0.67 * Math.cos(a), 0.39, 0.43, 0.39)
        bloom(put, 0.8 * Math.sin(a), y + 0.42, 0.75 * Math.cos(a), 0.15, i % 2 ? cream : pink)
      }
      break
    case 'rock':
      put('bud', '#837972', -0.16, 0.22, 0, 0.69, 0.61, 0.67, 0, 1.2, 0.31)
      put('bud', '#94aa51', -0.24, 0.63, -0.07, 0.54, 0.22, 0.46, 0, 0.7, 0.26)
      put('bud', '#b69b8a', 0.42, 0.11, 0.38, 0.38, 0.25, 0.3)
      foliage(put, 0.53, 0, -0.22, 0.48)
      break
    case 'towel':
      put('box', '#ff8847', 0, 0.035, 0, 0.94, 0.065, 1.88)
      for (const s of sides) {
        for (const z of [0.58, 0.69, 0.85]) put('box', z === 0.69 ? aqua : cream, 0, 0.072, s * z, 0.94, 0.015, 0.07)
        for (let i = -5; i <= 5; i++) put('box', cream, i * 0.084, 0.039, s * 0.966, 0.048, 0.03, 0.086)
      }
      bloom(put, 0, 0.075, 0, 0.28, cream)
      break
    case 'fence':
      for (const x of [-1, -0.5, 0, 0.5, 1]) {
        put('box', bamboo, x, 0.5, 0, 0.2, 1, 0.17)
        put('pyramid', cream, x, 1.09, 0, 0.16, 0.22, 0.14, 0, Math.PI / 4)
        for (const y of [0.27, 0.73]) put('bud', '#634d43', x, y, 0.102, 0.031)
      }
      for (const y of [0.27, 0.73]) put('box', oak, 0, y, -0.096, 2.2, 0.14, 0.075)
      foliage(put, 0.83, 0, 0.19, 0.54)
      bloom(put, 0.86, 0.32, 0.26, 0.14, pink)
      break
    case 'table':
      for (const s of sides) {
        put('box', oak, s * 0.63, 0.34, 0, 0.12, 0.12, 1.64)
        for (const z of sides) link(oak, [s * 0.63, 0.02, z * 0.52], [s * 0.63, 0.75, -z * 0.23], 0.093)
        put('box', bamboo, 0, 0.45, s * 0.73, 1.81, 0.097, 0.28)
      }
      for (let i = -2; i <= 2; i++) put('box', i % 2 ? '#bc7040' : bamboo, 0, 0.75, i * 0.182, 1.82, 0.115, 0.172)
      for (let x = -2; x <= 2; x++) {
        for (let z = -3; z <= 3; z++) put('box', (x + z) % 2 ? cream : pink, x * 0.128, 0.821, z * 0.128, 0.128, 0.019, 0.128)
      }
      put('rod', cream, 0, 0.86, 0, 0.23, 0.04, 0.23)
      for (const s of sides) put('bud', s < 0 ? honey : pink, 0.098 * s, 0.96, 0, 0.105)
      break
    case 'sandcastle':
      put('box', '#e4a654', 0, 0.26, 0, 1.1, 0.59, 0.96)
      for (const x of sides) for (const z of sides) turret(kit, x * 0.48, z * 0.41, 0.77, 0.21)
      turret(kit, 0, 0, 1.05, 0.36)
      put('rod', oak, 0, 1.36, 0, 0.025, 0.65, 0.025)
      put('box', pink, 0.174, 1.56, 0, 0.35, 0.18, 0.024)
      put('bud', '#925130', 0, 0.06, 0.49, 0.2, 0.31, 0.035)
      break
    default:
      return null
  }
  return kit.finish()
}
