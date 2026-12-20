import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { piece } from './modelPieces'

const STONE = ['#9b95a1', '#b6adac', '#8c8a9e', '#aba6b4', '#c4b8aa']
const LEAF = ['#569530', '#93c534', '#c4da4b', '#338440']
const SPRING = 1.95
const RADIUS = 1.16
const FOOT = 0.46

// Each wedge has its own chamfer and a slightly different depth. Merge the
// coloured faces once so the whole arch, stairs and foliage draw together.
function masonry(shape, depth, color) {
  const block = new THREE.ExtrudeGeometry(shape, {
    depth, bevelThickness: 0.035, bevelSize: 0.032, bevelSegments: 1,
  }).translate(0, 0, -depth / 2)
  const paint = new THREE.Color(color)
  const colors = new Float32Array(block.attributes.position.count * 3)
  for (let i = 0; i < colors.length; i += 3) paint.toArray(colors, i)
  block.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return block
}

function slab(x, y, z, width, height, depth, color) {
  const shape = new THREE.Shape()
  shape.moveTo(-width / 2, 0)
  shape.lineTo(width / 2, 0)
  shape.lineTo(width / 2, height)
  shape.lineTo(-width / 2, height)
  shape.closePath()
  return masonry(shape, depth, color).translate(x, y, z)
}

// A slender glowing diamond and two stems, repeated around the arch.
function glyph(strokes, x, y, z, turn, scale) {
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      strokes.push(piece('box', '#b6ffff', [side * 0.055, end * 0.06, 0], [0.026, 0.18, 0.012],
        [0, 0, side * end * 0.73]).scale(scale, scale, 1).rotateZ(turn).translate(x, y, z))
    }
    strokes.push(piece('box', '#55eaff', [0, side * 0.155, 0], [0.028, 0.095, 0.012])
      .scale(scale, scale, 1).rotateZ(turn).translate(x, y, z))
  }
}

export function buildPortal() {
  const stones = []
  const strokes = []
  const add = (...args) => stones.push(piece(...args).toNonIndexed())
  for (let i = 0; i < 3; i++) {
    const z = 1.5 - i * 0.42
    const top = 0.065 + i * 0.18
    stones.push(slab(0, -0.36, z, 2.64 - i * 0.12, top + 0.36, 0.43, STONE[i + 1]))
  }
  stones.push(slab(0, -0.35, 0, 3.9, FOOT + 0.31, 0.93, '#817d91'))
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const depth = i === 1 ? 0.76 : 0.83
      const y = FOOT + i * 0.5
      stones.push(slab(1.46 * side, y + 0.035, 0, 0.55, 0.42, depth, STONE[i + 1 + side]))
      if (i === 1) glyph(strokes, 1.46 * side, y + 0.25, depth / 2 + 0.04, 0, 0.9)
    }
    stones.push(slab(1.77 * side, -0.3, 0.35, 0.63, 1.03, 1.24, STONE[2]))
    stones.push(slab(1.77 * side, 0.8, 0.35, 0.69, 0.13, 1.3, STONE[1]))
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4
      add('bud', LEAF[i % 4], [side * (1.66 + 0.32 * Math.cos(a)), 0.19, 1.14 + 0.24 * Math.sin(a)],
        [0.12, 0.29 + 0.1 * Math.cos(a), 0.095], [0.65 * Math.sin(a), a, 0.66 * Math.cos(a)])
    }
  }
  const step = Math.PI / 11
  for (let i = 0; i < 11; i++) {
    const angle = (i + 0.5) * step
    const key = i === 5
    const depth = key ? 1 : 0.77 + 0.06 * (i % 3)
    const outer = key ? 1.97 : 1.73 + 0.025 * Math.sin(i * 5)
    const inner = key ? 1.09 : RADIUS
    const shape = new THREE.Shape()
    for (const [j, r] of [inner, outer, outer, inner].entries()) {
      const a = angle + (j < 2 ? -1 : 1) * (step / 2 - 0.032 / r)
      const x = r * Math.cos(a)
      const y = SPRING + r * Math.sin(a)
      if (j === 0) shape.moveTo(x, y)
      else shape.lineTo(x, y)
    }
    shape.closePath()
    stones.push(masonry(shape, depth, STONE[(i * 3 + 1) % STONE.length]))
    if (i % 2) {
      const r = (outer + inner) / 2
      glyph(strokes, r * Math.cos(angle), SPRING + r * Math.sin(angle), depth / 2 + 0.04, angle - Math.PI / 2, key ? 1.55 : 0.9)
    }
  }
  // Trailing leaves wind down one shoulder, leaving the keystone clear.
  for (let i = 0; i < 23; i++) {
    const a = 2.06 + Math.min(i, 15) * 0.066
    const r = 1.77 + 0.09 * Math.cos(i * 3)
    const y = SPRING + Math.sin(a) * r - Math.max(0, i - 15) * 0.13
    add('bud', LEAF[i % 4], [r * Math.cos(a), y, 0.35 + 0.14 * Math.sin(i * 4)],
      [0.13, 0.23, 0.12], [0.45, 0, Math.sin(i * 3.6)])
  }
  const opening = new THREE.Shape()
  opening.moveTo(-1.19, FOOT - 0.04)
  opening.lineTo(1.19, FOOT - 0.04)
  opening.absarc(0, SPRING, 1.19, 0, Math.PI, false)
  opening.closePath()
  return {
    frame: mergeGeometries(stones),
    runes: mergeGeometries(strokes),
    window: new THREE.ShapeGeometry(opening),
  }
}
